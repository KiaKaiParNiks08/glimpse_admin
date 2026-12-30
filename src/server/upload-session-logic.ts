export const LEGACY_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MiB (supported for in-flight sessions)
export const DEFAULT_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB (under 4.5 MB serverless limit)
export const MAX_CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB
export const S3_MIN_MULTIPART_PART_BYTES = 5 * 1024 * 1024; // 5 MiB S3 minimum non-final part size
export const STREAMING_ASSEMBLY_THRESHOLD_BYTES = 16 * 1024 * 1024; // Stream via S3 multipart above 16 MiB

export const UNSTARTED_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours if never received a chunk
export const ACTIVE_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours after last chunk

export type UploadSessionStatus =
  | 'pending'
  | 'in_progress'
  | 'ready'
  | 'completing'
  | 'completed'
  | 'expired'
  | 'cancelled';

export interface UploadSessionLike {
  id: string;
  file_size: string | number;
  chunk_size: number;
  total_chunks: number;
  received_bytes: string | number;
  next_chunk_index: number;
  status: string;
  expires_at?: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ChunkProgressSnapshot {
  received_bytes: number;
  received_chunks: number;
  expected_chunks: number;
  received_chunk_indexes: number[];
  next_chunk_index: number;
  is_ready: boolean;
}

/**
 * Compute expected byte size for chunk `chunkIndex` of a session.
 * Chunk i = bytes [i * chunk_size, min((i+1) * chunk_size, file_size)).
 */
export function getExpectedChunkLength(
  fileSize: number,
  chunkSize: number,
  chunkIndex: number
): number {
  const start = chunkIndex * chunkSize;
  if (start < 0 || start >= fileSize) return 0;
  const end = Math.min((chunkIndex + 1) * chunkSize, fileSize);
  return Math.max(0, end - start);
}

/**
 * Compute contiguous next_chunk_index, total bytes, and sorted chunk indexes.
 */
export function computeChunkProgress(
  chunks: Array<{ chunk_index: number; byte_length: number | string }>,
  fileSize: number,
  expectedChunks: number
): ChunkProgressSnapshot {
  const sortedIndexes = Array.from(new Set(chunks.map((c) => Number(c.chunk_index)))).sort(
    (a, b) => a - b
  );
  const receivedSet = new Set(sortedIndexes);

  let nextChunkIndex = 0;
  while (nextChunkIndex < expectedChunks && receivedSet.has(nextChunkIndex)) {
    nextChunkIndex++;
  }

  const receivedBytes = chunks.reduce((acc, c) => acc + Number(c.byte_length), 0);
  const isReady =
    receivedBytes === fileSize &&
    sortedIndexes.length === expectedChunks &&
    nextChunkIndex >= expectedChunks;

  return {
    received_bytes: receivedBytes,
    received_chunks: sortedIndexes.length,
    expected_chunks: expectedChunks,
    received_chunk_indexes: sortedIndexes,
    next_chunk_index: nextChunkIndex,
    is_ready: isReady,
  };
}

/**
 * Resolve effective session expiration timestamp.
 * Abandoned sessions expire after 2h with zero chunks, or 24h after last chunk.
 */
export function getEffectiveExpiresAt(session: UploadSessionLike): Date {
  if (session.expires_at) {
    return new Date(session.expires_at);
  }
  const hasChunks =
    Number(session.received_bytes) > 0 ||
    session.status === 'in_progress' ||
    session.status === 'ready';
  const baseMs = new Date(hasChunks ? session.updated_at : session.created_at).getTime();
  return new Date(baseMs + (hasChunks ? ACTIVE_SESSION_TTL_MS : UNSTARTED_SESSION_TTL_MS));
}

/**
 * Completed sessions never expire. Pending/in_progress/ready sessions expire at TTL.
 */
export function isUploadSessionExpired(
  session: UploadSessionLike,
  now: Date = new Date()
): boolean {
  if (session.status === 'completed') return false;
  if (session.status === 'expired') return true;
  return getEffectiveExpiresAt(session).getTime() <= now.getTime();
}

export function deriveUploadSessionStatus(
  session: UploadSessionLike,
  progress: ChunkProgressSnapshot,
  now: Date = new Date()
): 'pending' | 'in_progress' | 'ready' | 'completed' | 'expired' {
  if (session.status === 'completed') return 'completed';
  if (isUploadSessionExpired(session, now)) return 'expired';
  if (progress.is_ready || session.status === 'ready') return 'ready';
  if (progress.received_chunks > 0 || Number(session.received_bytes) > 0) return 'in_progress';
  return 'pending';
}

export function buildIncompleteChunksErrorBody(
  uploadId: string,
  fileSize: number,
  progress: ChunkProgressSnapshot
) {
  return {
    code: 'INCOMPLETE_CHUNKS' as const,
    message: 'Upload is not finished yet. Please retry.',
    data: {
      upload_id: uploadId,
      received_chunks: progress.received_chunks,
      expected_chunks: progress.expected_chunks,
      received_bytes: progress.received_bytes,
      file_size: fileSize,
      next_chunk_index: progress.next_chunk_index,
    },
  };
}

/**
 * Parse and validate an optional Content-Length header on raw chunk PUTs.
 */
export function parseOptionalContentLength(
  headerValue: string | null,
  maxAllowedBytes: number = MAX_CHUNK_SIZE
):
  | { present: false }
  | { present: true; ok: true; value: number }
  | { present: true; ok: false; status: 400 | 413; message: string } {
  if (headerValue === null || headerValue.trim() === '') {
    return { present: false };
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { present: true, ok: false, status: 400, message: 'Invalid Content-Length header' };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      present: true,
      ok: false,
      status: 400,
      message: 'Content-Length must be a positive integer',
    };
  }
  if (parsed > maxAllowedBytes) {
    return {
      present: true,
      ok: false,
      status: 413,
      message: `Chunk size ${parsed} bytes exceeds maximum allowed ${maxAllowedBytes} bytes`,
    };
  }
  return { present: true, ok: true, value: parsed };
}

/**
 * Group ordered chunks into S3 multipart part batches so every non-final part
 * is at least `minPartBytes` (default 5 MiB), while the final part carries any remainder.
 */
export function buildMultipartPartBatches<T extends { byte_length: number | string }>(
  orderedChunks: T[],
  minPartBytes: number = S3_MIN_MULTIPART_PART_BYTES
): T[][] {
  if (orderedChunks.length === 0) return [];
  const batches: T[][] = [];
  let current: T[] = [];
  let currentBytes = 0;

  for (let i = 0; i < orderedChunks.length; i++) {
    const chunk = orderedChunks[i]!;
    current.push(chunk);
    currentBytes += Number(chunk.byte_length);

    const isLast = i === orderedChunks.length - 1;
    if (isLast || currentBytes >= minPartBytes) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
  }

  return batches;
}

function isThumbnailPurpose(purpose: string | undefined | null): boolean {
  return purpose === 'feed_thumbnail' || purpose === 'session_thumbnail';
}

/**
 * Deduplicate `upload_ids` for `kind: "feed_post"` and exclude any thumbnail session
 * (either matching `thumbnail_upload_id` or having `purpose: "feed_thumbnail"`) so a
 * video poster is never emitted as a separate `post_media` image slide.
 */
export function partitionFeedUploadIds(input: {
  uploadIds: string[];
  thumbnailUploadId: string | null;
  sessionPurposes: ReadonlyMap<string, string>;
}): { mediaUploadIds: string[]; thumbnailUploadId: string | null } {
  let resolvedThumbnailId = input.thumbnailUploadId;
  const mediaUploadIds: string[] = [];
  const seenMedia = new Set<string>();

  for (const id of input.uploadIds) {
    const purpose = input.sessionPurposes.get(id);
    if (id === resolvedThumbnailId || isThumbnailPurpose(purpose)) {
      if (!resolvedThumbnailId) {
        resolvedThumbnailId = id;
      }
      continue;
    }
    if (!seenMedia.has(id)) {
      seenMedia.add(id);
      mediaUploadIds.push(id);
    }
  }

  return {
    mediaUploadIds,
    thumbnailUploadId: resolvedThumbnailId,
  };
}

/**
 * Deduplicate `upload_ids` for `kind: "session_media"` and separate out any thumbnail
 * sessions (either in `thumbnail_upload_ids` or `purpose: "session_thumbnail"`) so
 * video posters attach only to video rows and never become extra gallery photo tiles.
 */
export function partitionSessionUploadIds(input: {
  uploadIds: string[];
  thumbnailUploadIds: string[];
  sessionPurposes: ReadonlyMap<string, string>;
}): { mediaUploadIds: string[]; thumbnailUploadIds: string[] } {
  const thumbnailUploadIds: string[] = [];
  const thumbSet = new Set<string>();

  for (const thumbId of input.thumbnailUploadIds) {
    if (!thumbSet.has(thumbId)) {
      thumbSet.add(thumbId);
      thumbnailUploadIds.push(thumbId);
    }
  }

  const mediaUploadIds: string[] = [];
  const seenMedia = new Set<string>();

  for (const id of input.uploadIds) {
    const purpose = input.sessionPurposes.get(id);
    if (thumbSet.has(id) || isThumbnailPurpose(purpose)) {
      if (!thumbSet.has(id)) {
        thumbSet.add(id);
        thumbnailUploadIds.push(id);
      }
      continue;
    }
    if (!seenMedia.has(id)) {
      seenMedia.add(id);
      mediaUploadIds.push(id);
    }
  }

  return {
    mediaUploadIds,
    thumbnailUploadIds,
  };
}
