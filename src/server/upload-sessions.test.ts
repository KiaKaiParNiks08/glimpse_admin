import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SESSION_TTL_MS,
  DEFAULT_CHUNK_SIZE,
  LEGACY_CHUNK_SIZE,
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
  partitionFeedUploadIds,
  partitionSessionUploadIds,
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
  await t.test('default chunk size (4 MiB for new sessions), legacy 2 MiB chunk size, and max chunk size comply with limits', () => {
    assert.equal(LEGACY_CHUNK_SIZE, 2097152); // 2 MiB for in-flight sessions
    assert.equal(DEFAULT_CHUNK_SIZE, 4194304); // 4 MiB for new sessions (under 4.5 MB platform cap)
    assert.equal(MAX_CHUNK_SIZE, 8388608); // 8 MiB
  });

  await t.test('expected chunk length calculates exact slice boundaries', () => {
    const fileSize = 5242880; // 5 MiB (3 chunks of 2 MiB, 2 MiB, 1 MiB)
    assert.equal(getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, 0), 2097152);
    assert.equal(getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, 1), 2097152);
    assert.equal(getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, 2), 1048576);
    assert.equal(getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, 3), 0);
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

  await t.test('22 MB legacy 2 MiB session chunk 5 and all 11 chunks complete cleanly with zero 10 MB cap', () => {
    const fileSize = 22_000_000;
    const expectedChunks = Math.ceil(fileSize / LEGACY_CHUNK_SIZE);
    assert.equal(expectedChunks, 11);
    assert.equal(getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, 5), LEGACY_CHUNK_SIZE);

    const chunks = Array.from({ length: expectedChunks }, (_, idx) => ({
      chunk_index: idx,
      byte_length: getExpectedChunkLength(fileSize, LEGACY_CHUNK_SIZE, idx),
    }));

    const afterFive = computeChunkProgress(chunks.slice(0, 6), fileSize, expectedChunks);
    assert.equal(afterFive.received_bytes, 6 * LEGACY_CHUNK_SIZE);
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

  await t.test('80 MB video (2 MiB and 4 MiB chunks) and 16 MiB+1 byte boundary batch cleanly >= 5 MiB per non-final S3 multipart part', () => {
    for (const [fileSize, chunkSize] of [
      [80_000_000, LEGACY_CHUNK_SIZE],
      [80_000_000, DEFAULT_CHUNK_SIZE],
      [16 * 1024 * 1024 + 1, LEGACY_CHUNK_SIZE],
    ] as const) {
      const expectedChunks = Math.ceil(fileSize / chunkSize);
      const chunks = Array.from({ length: expectedChunks }, (_, idx) => ({
        chunk_index: idx,
        byte_length: getExpectedChunkLength(fileSize, chunkSize, idx),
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
    assert.equal(expectedChunks, 4);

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

  await t.test('feed_post deduplicates thumbnail session from upload_ids so poster never becomes an image slide', () => {
    const purposes = new Map<string, string>([
      ['up_VIDEO', 'feed_media'],
      ['up_THUMB', 'feed_thumbnail'],
    ]);

    const res = partitionFeedUploadIds({
      uploadIds: ['up_VIDEO', 'up_THUMB', 'up_VIDEO'],
      thumbnailUploadId: 'up_THUMB',
      sessionPurposes: purposes,
    });
    assert.deepEqual(res.mediaUploadIds, ['up_VIDEO']);
    assert.equal(res.thumbnailUploadId, 'up_THUMB');

    // Even when thumbnail_upload_id is omitted, a feed_thumbnail session is extracted rather than emitted as a slide
    const inferred = partitionFeedUploadIds({
      uploadIds: ['up_THUMB', 'up_VIDEO'],
      thumbnailUploadId: null,
      sessionPurposes: purposes,
    });
    assert.deepEqual(inferred.mediaUploadIds, ['up_VIDEO']);
    assert.equal(inferred.thumbnailUploadId, 'up_THUMB');

    // Poster-only payload produces zero mediaUploadIds so complete refuses to publish an image stand-in
    const posterOnly = partitionFeedUploadIds({
      uploadIds: ['up_THUMB'],
      thumbnailUploadId: 'up_THUMB',
      sessionPurposes: purposes,
    });
    assert.deepEqual(posterOnly.mediaUploadIds, []);
  });

  await t.test('session_media deduplicates thumbnail_upload_ids so video posters never become extra photo tiles', () => {
    const purposes = new Map<string, string>([
      ['up_VIDEO', 'session_media'],
      ['up_PHOTO', 'session_media'],
      ['up_THUMB', 'session_thumbnail'],
    ]);

    const res = partitionSessionUploadIds({
      uploadIds: ['up_VIDEO', 'up_THUMB', 'up_PHOTO'],
      thumbnailUploadIds: ['up_THUMB'],
      sessionPurposes: purposes,
    });
    assert.deepEqual(res.mediaUploadIds, ['up_VIDEO', 'up_PHOTO']);
    assert.deepEqual(res.thumbnailUploadIds, ['up_THUMB']);
  });

  await t.test('out-of-order pipelined chunks track lowest missing next_chunk_index until ready', () => {
    const fileSize = 14_000_000; // 4 chunks at 4 MiB
    const expectedChunks = Math.ceil(fileSize / DEFAULT_CHUNK_SIZE);
    assert.equal(expectedChunks, 4);

    // Chunks 0, 1, and 3 arrive before chunk 2
    const outOfOrder = [0, 1, 3].map((idx) => ({
      chunk_index: idx,
      byte_length: getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, idx),
    }));
    const mid = computeChunkProgress(outOfOrder, fileSize, expectedChunks);
    assert.equal(mid.next_chunk_index, 2);
    assert.equal(mid.is_ready, false);

    // Chunk 2 arrives -> ready and contiguous
    outOfOrder.push({
      chunk_index: 2,
      byte_length: getExpectedChunkLength(fileSize, DEFAULT_CHUNK_SIZE, 2),
    });
    const done = computeChunkProgress(outOfOrder, fileSize, expectedChunks);
    assert.equal(done.next_chunk_index, 4);
    assert.equal(done.received_bytes, fileSize);
    assert.equal(done.is_ready, true);
  });
});
