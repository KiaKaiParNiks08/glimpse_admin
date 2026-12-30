import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SESSION_TTL_MS,
  DEFAULT_CHUNK_SIZE,
  MAX_CHUNK_SIZE,
  S3_MIN_MULTIPART_PART_BYTES,
  UNSTARTED_SESSION_TTL_MS,
  buildIncompleteChunksErrorBody,
  buildMultipartPartBatches,
  computeChunkProgress,
  deriveUploadSessionStatus,
  getEffectiveExpiresAt,
  getExpectedChunkLength,
  isUploadSessionExpired,
  parseOptionalContentLength,
  type UploadSessionLike,
} from './upload-session-logic.ts';
import { validateMediaFile } from '../lib/upload-rules.ts';

function makeSession(overrides: Partial<UploadSessionLike> = {}): UploadSessionLike {
  const now = new Date();
  return {
    id: 'up_test123',
    file_size: 1024,
    chunk_size: DEFAULT_CHUNK_SIZE,
    total_chunks: 1,
    received_bytes: 0,
    next_chunk_index: 0,
    status: 'pending',
    expires_at: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('resumable upload contracts and reliability logic', async (t) => {
  await t.test('default chunk size and max chunk size comply with client expectations', () => {
    assert.equal(DEFAULT_CHUNK_SIZE, 2097152); // 2 MiB
    assert.equal(MAX_CHUNK_SIZE, 8388608); // 8 MiB
  });

  await t.test('expected chunk length calculates exact slice boundaries', () => {
    const fileSize = 5242880; // 5 MiB (3 chunks of 2 MiB, 2 MiB, 1 MiB)
    assert.equal(getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 0), 2097152);
    assert.equal(getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 1), 2097152);
    assert.equal(getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 2), 1048576);
    assert.equal(getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 3), 0);
  });

  await t.test('single-chunk upload under 2 MiB reaches ready state after chunk 0 PUT', () => {
    const session = makeSession({ file_size: 345678, total_chunks: 1 });
    const zeroProgress = computeChunkProgress([], 345678, 1);
    assert.equal(zeroProgress.is_ready, false);
    assert.equal(deriveUploadSessionStatus(session, zeroProgress), 'pending');

    const oneProgress = computeChunkProgress([{ chunk_index: 0, byte_length: 345678 }], 345678, 1);
    assert.equal(oneProgress.is_ready, true);
    assert.equal(oneProgress.received_bytes, 345678);
    assert.equal(oneProgress.next_chunk_index, 1);
    assert.deepEqual(oneProgress.received_chunk_indexes, [0]);
    assert.equal(deriveUploadSessionStatus(session, oneProgress), 'ready');
  });

  await t.test('zero PUTs builds standard 400 INCOMPLETE_CHUNKS payload without throwing', () => {
    const progress = computeChunkProgress([], 3456789, 2);
    const body = buildIncompleteChunksErrorBody('up_abc123', 3456789, progress);
    assert.deepEqual(body, {
      code: 'INCOMPLETE_CHUNKS',
      message: 'Upload is not finished yet. Please retry.',
      data: {
        upload_id: 'up_abc123',
        received_chunks: 0,
        expected_chunks: 2,
        received_bytes: 0,
        file_size: 3456789,
        next_chunk_index: 0,
      },
    });
  });

  await t.test('idempotent duplicate chunk rows never double-count received_bytes when deduplicated', () => {
    const store = new Map<number, number>();
    store.set(0, 2097152);
    store.set(0, 2097152); // duplicate PUT chunk 0

    const rows = Array.from(store.entries()).map(([chunk_index, byte_length]) => ({
      chunk_index,
      byte_length,
    }));
    const progress = computeChunkProgress(rows, 3000000, 2);
    assert.equal(progress.received_bytes, 2097152);
    assert.equal(progress.next_chunk_index, 1);
    assert.equal(progress.is_ready, false);

    store.set(1, 3000000 - 2097152);
    const completeProgress = computeChunkProgress(
      Array.from(store.entries()).map(([chunk_index, byte_length]) => ({
        chunk_index,
        byte_length,
      })),
      3000000,
      2
    );
    assert.equal(completeProgress.is_ready, true);
    assert.equal(completeProgress.received_bytes, 3000000);
    assert.equal(completeProgress.next_chunk_index, 2);
  });

  await t.test('optional Content-Length allows omitted header (Dio stream) and rejects invalid/oversized values', () => {
    assert.deepEqual(parseOptionalContentLength(null), { present: false });
    assert.deepEqual(parseOptionalContentLength(''), { present: false });
    assert.deepEqual(parseOptionalContentLength('2097152'), {
      present: true,
      ok: true,
      value: 2097152,
    });
    const tooLarge = parseOptionalContentLength(String(MAX_CHUNK_SIZE + 1));
    assert.equal(tooLarge.present, true);
    if (tooLarge.present && !tooLarge.ok) {
      assert.equal(tooLarge.status, 413);
    }
    const invalid = parseOptionalContentLength('abc');
    assert.equal(invalid.present, true);
    if (invalid.present && !invalid.ok) {
      assert.equal(invalid.status, 400);
    }
  });

  await t.test('session TTL expires unstarted sessions at 2h, active at 24h, and never expires completed sessions', () => {
    const start = new Date('2026-12-28T10:00:00.000Z');
    const unstarted = makeSession({ created_at: start, updated_at: start, received_bytes: 0 });
    assert.equal(
      getEffectiveExpiresAt(unstarted).getTime(),
      start.getTime() + UNSTARTED_SESSION_TTL_MS
    );
    assert.equal(
      isUploadSessionExpired(unstarted, new Date(start.getTime() + UNSTARTED_SESSION_TTL_MS - 1000)),
      false
    );
    assert.equal(
      isUploadSessionExpired(unstarted, new Date(start.getTime() + UNSTARTED_SESSION_TTL_MS + 1000)),
      true
    );

    const active = makeSession({
      status: 'in_progress',
      received_bytes: 2097152,
      created_at: start,
      updated_at: start,
    });
    assert.equal(getEffectiveExpiresAt(active).getTime(), start.getTime() + ACTIVE_SESSION_TTL_MS);
    assert.equal(
      isUploadSessionExpired(active, new Date(start.getTime() + UNSTARTED_SESSION_TTL_MS + 1000)),
      false
    );
    assert.equal(
      isUploadSessionExpired(active, new Date(start.getTime() + ACTIVE_SESSION_TTL_MS + 1000)),
      true
    );

    const completed = makeSession({
      status: 'completed',
      expires_at: new Date('2020-01-01T00:00:00.000Z'),
    });
    assert.equal(isUploadSessionExpired(completed, new Date('2030-01-01T00:00:00.000Z')), false);
  });

  await t.test('22 MB file chunk 5 and all 11 chunks complete cleanly with zero 10 MB cap', () => {
    const fileSize = 22_000_000;
    const expectedChunks = Math.ceil(fileSize / DEFAULT_CHUNK_SIZE);
    assert.equal(expectedChunks, 11);
    assert.equal(getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 5), DEFAULT_CHUNK_SIZE);

    const chunks = Array.from({ length: expectedChunks }, (_, idx) => ({
      chunk_index: idx,
      byte_length: getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, idx),
    }));

    const afterFive = computeChunkProgress(chunks.slice(0, 6), fileSize, expectedChunks);
    assert.equal(afterFive.received_bytes, 6 * DEFAULT_CHUNK_SIZE);
    assert.equal(afterFive.next_chunk_index, 6);
    assert.equal(afterFive.is_ready, false);

    const full = computeChunkProgress(chunks, fileSize, expectedChunks);
    assert.equal(full.received_bytes, fileSize);
    assert.equal(full.next_chunk_index, expectedChunks);
    assert.equal(full.is_ready, true);
  });

  await t.test('original media validation accepts 80 MB / 200 MB videos and 15 MB / 25 MB images when enforceMaxSize is false', () => {
    assert.equal(
      validateMediaFile({ type: 'video/mp4', size: 80_000_000 }, 'video', { enforceMaxSize: false }),
      null
    );
    assert.equal(
      validateMediaFile({ type: 'video/quicktime', size: 200 * 1024 * 1024 }, 'video', {
        enforceMaxSize: false,
      }),
      null
    );
    assert.equal(
      validateMediaFile({ type: 'image/jpeg', size: 15_000_000 }, 'image', { enforceMaxSize: false }),
      null
    );
    assert.equal(
      validateMediaFile({ type: 'image/heic', size: 25 * 1024 * 1024 }, 'image', {
        enforceMaxSize: false,
      }),
      null
    );

    // Still rejects empty files and invalid MIME types
    assert.match(
      validateMediaFile({ type: 'video/mp4', size: 0 }, 'video', { enforceMaxSize: false }) ?? '',
      /too small or empty/i
    );
    assert.match(
      validateMediaFile({ type: 'application/pdf', size: 15_000_000 }, 'image', {
        enforceMaxSize: false,
      }) ?? '',
      /Invalid image type/i
    );
  });

  await t.test('80 MB video (40 chunks) and 16 MiB+1 byte boundary batch cleanly >= 5 MiB per non-final S3 multipart part', () => {
    for (const fileSize of [80_000_000, 16 * 1024 * 1024 + 1]) {
      const expectedChunks = Math.ceil(fileSize / DEFAULT_CHUNK_SIZE);
      const chunks = Array.from({ length: expectedChunks }, (_, idx) => ({
        chunk_index: idx,
        byte_length: getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, idx),
      }));

      const progress = computeChunkProgress(chunks, fileSize, expectedChunks);
      assert.equal(progress.received_bytes, fileSize);
      assert.equal(progress.is_ready, true);

      const batches = buildMultipartPartBatches(chunks);
      assert.ok(batches.length >= 2);

      let sumBytes = 0;
      const flattenedIndexes: number[] = [];
      for (let i = 0; i < batches.length; i++) {
        const batchBytes = batches[i]!.reduce((acc, c) => acc + c.byte_length, 0);
        if (i < batches.length - 1) {
          assert.ok(
            batchBytes >= S3_MIN_MULTIPART_PART_BYTES,
            `Non-final part ${i} had ${batchBytes} bytes (< 5 MiB)`
          );
        }
        sumBytes += batchBytes;
        for (const c of batches[i]!) flattenedIndexes.push(c.chunk_index);
      }
      assert.equal(sumBytes, fileSize);
      assert.deepEqual(
        flattenedIndexes,
        chunks.map((c) => c.chunk_index)
      );
    }
  });

  await t.test('six 15 MB original image sessions complete full chunk sets cleanly', () => {
    const fileSize = 15_000_000;
    const expectedChunks = Math.ceil(fileSize / DEFAULT_CHUNK_SIZE);
    assert.equal(expectedChunks, 8);

    const sessions = Array.from({ length: 6 }, (_, sIdx) => {
      const chunks = Array.from({ length: expectedChunks }, (_, cIdx) => ({
        chunk_index: cIdx,
        byte_length: getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, cIdx),
      }));
      const progress = computeChunkProgress(chunks, fileSize, expectedChunks);
      return { uploadId: `up_img_${sIdx + 1}`, progress };
    });

    assert.equal(sessions.length, 6);
    for (const s of sessions) {
      assert.equal(s.progress.is_ready, true);
      assert.equal(s.progress.received_bytes, fileSize);
    }
  });
});
