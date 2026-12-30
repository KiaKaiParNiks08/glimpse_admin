import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SESSION_TTL_MS,
  DEFAULT_CHUNK_SIZE,
  MAX_CHUNK_SIZE,
  UNSTARTED_SESSION_TTL_MS,
  buildIncompleteChunksErrorBody,
  computeChunkProgress,
  deriveUploadSessionStatus,
  getEffectiveExpiresAt,
  getExpectedChunkLength,
  isUploadSessionExpired,
  parseOptionalContentLength,
  type UploadSessionLike,
} from './upload-session-logic.ts';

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
});
