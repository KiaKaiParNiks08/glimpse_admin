import { randomUUID } from 'crypto';
import prisma from '@/server/prisma';
import { getMediaKind, isS3Configured, saveUploadedBuffer } from '@/lib/upload';
import { aspectRatio, readMediaDimensions } from '@/lib/media-dimensions';
import {
  abortMultipartUpload,
  completeMultipartUpload,
  createMultipartUpload,
  deleteObjectByKey,
  generateS3Key,
  getObjectBuffer,
  getStoredObjectUrl,
  putObjectFromBuffer,
  uploadMultipartPart,
} from '@/lib/s3-presign';
import {
  DEFAULT_CHUNK_SIZE,
  MAX_CHUNK_SIZE,
  STREAMING_ASSEMBLY_THRESHOLD_BYTES,
  buildMultipartPartBatches,
  computeChunkProgress,
  deriveUploadSessionStatus,
  getEffectiveExpiresAt,
  isUploadSessionExpired,
  type ChunkProgressSnapshot,
} from './upload-session-logic';

export { DEFAULT_CHUNK_SIZE, MAX_CHUNK_SIZE };

let schemaEnsured = false;

export async function ensureUploadSessionsSchema(): Promise<void> {
  if (schemaEnsured) return;
  try {
    await prisma.$queryRawUnsafe(
      `SELECT "expires_at", "completed_at", "result_json" FROM "upload_sessions" LIMIT 0`
    );
    schemaEnsured = true;
    return;
  } catch {
    // Table or new columns missing on older DB -> create/alter idempotently below
  }
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS upload_sessions (
        id TEXT PRIMARY KEY,
        user_id UUID NOT NULL,
        event_id UUID NOT NULL,
        filename TEXT NOT NULL,
        file_size BIGINT NOT NULL,
        content_type TEXT NOT NULL,
        purpose TEXT NOT NULL,
        meta JSONB,
        chunk_size INTEGER NOT NULL DEFAULT 2097152,
        total_chunks INTEGER NOT NULL,
        received_bytes BIGINT NOT NULL DEFAULT 0,
        next_chunk_index INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        final_media_url TEXT,
        final_storage_key TEXT,
        expires_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        result_json JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE upload_sessions
        ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS result_json JSONB;
      CREATE INDEX IF NOT EXISTS idx_upload_sessions_user_event ON upload_sessions(user_id, event_id);
      CREATE INDEX IF NOT EXISTS idx_upload_sessions_status_expires ON upload_sessions(status, expires_at);

      CREATE TABLE IF NOT EXISTS upload_session_chunks (
        upload_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        byte_length INTEGER NOT NULL,
        storage_key TEXT,
        chunk_data BYTEA,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (upload_id, chunk_index)
      );
    `);
    schemaEnsured = true;
  } catch (error) {
    console.error('[upload-sessions] ensureUploadSessionsSchema warning:', error);
    schemaEnsured = true;
  }
}

export interface UploadSessionRow {
  id: string;
  user_id: string;
  event_id: string;
  filename: string;
  file_size: string | number;
  content_type: string;
  purpose: string;
  meta: unknown;
  chunk_size: number;
  total_chunks: number;
  received_bytes: string | number;
  next_chunk_index: number;
  status: string;
  final_media_url: string | null;
  final_storage_key: string | null;
  expires_at: Date | null;
  completed_at: Date | null;
  result_json: unknown;
  created_at: Date;
  updated_at: Date;
}

export interface CreateUploadSessionInput {
  userId: string;
  eventId: string;
  filename: string;
  fileSizeBytes: number;
  contentType: string;
  purpose: string;
  meta?: unknown;
}

export async function createUploadSession(input: CreateUploadSessionInput): Promise<{
  upload_id: string;
  chunk_size: number;
  total_chunks: number;
  next_chunk_index: number;
}> {
  await ensureUploadSessionsSchema();

  const uploadId = `up_${randomUUID().replace(/-/g, '')}`;
  const chunkSize = DEFAULT_CHUNK_SIZE;
  const totalChunks = Math.max(1, Math.ceil(input.fileSizeBytes / chunkSize));

  await prisma.$executeRawUnsafe(
    `
    INSERT INTO upload_sessions (
      id, user_id, event_id, filename, file_size, content_type,
      purpose, meta, chunk_size, total_chunks, received_bytes, next_chunk_index, status, expires_at
    ) VALUES (
      $1, $2::uuid, $3::uuid, $4, $5, $6,
      $7, $8::jsonb, $9, $10, 0, 0, 'pending', NOW() + INTERVAL '2 hours'
    )
  `,
    uploadId,
    input.userId,
    input.eventId,
    input.filename,
    input.fileSizeBytes,
    input.contentType,
    input.purpose,
    JSON.stringify(input.meta ?? {}),
    chunkSize,
    totalChunks
  );

  return {
    upload_id: uploadId,
    chunk_size: chunkSize,
    total_chunks: totalChunks,
    next_chunk_index: 0,
  };
}

export async function getUploadSession(uploadId: string): Promise<UploadSessionRow | null> {
  await ensureUploadSessionsSchema();
  const rows = await prisma.$queryRawUnsafe<UploadSessionRow[]>(
    `SELECT * FROM upload_sessions WHERE id = $1 LIMIT 1`,
    uploadId
  );
  return rows[0] || null;
}

export async function markUploadSessionExpired(uploadId: string): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE upload_sessions SET status = 'expired', updated_at = NOW() WHERE id = $1 AND status NOT IN ('completed', 'cancelled', 'expired')`,
      uploadId
    );
  } catch (err) {
    console.warn('[upload-sessions] markUploadSessionExpired warning:', err);
  }
}

export async function getUploadSessionChunkRows(
  uploadId: string
): Promise<Array<{ chunk_index: number; byte_length: number }>> {
  return prisma.$queryRawUnsafe<Array<{ chunk_index: number; byte_length: number }>>(
    `SELECT chunk_index, byte_length FROM upload_session_chunks WHERE upload_id = $1 ORDER BY chunk_index ASC`,
    uploadId
  );
}

export async function getUploadSessionStatusDetails(uploadId: string): Promise<{
  session: UploadSessionRow;
  status: 'pending' | 'in_progress' | 'ready' | 'completed' | 'expired';
  progress: ChunkProgressSnapshot;
  expiresAt: Date;
} | null> {
  const session = await getUploadSession(uploadId);
  if (!session || session.status === 'cancelled') {
    return null;
  }

  const chunks = await getUploadSessionChunkRows(uploadId);
  const progress = computeChunkProgress(
    chunks,
    Number(session.file_size),
    session.total_chunks
  );
  const now = new Date();
  const status = deriveUploadSessionStatus(session, progress, now);

  if (status === 'expired' && session.status !== 'expired') {
    await markUploadSessionExpired(uploadId);
  }

  return {
    session,
    status,
    progress,
    expiresAt: getEffectiveExpiresAt(session),
  };
}

export async function saveUploadChunk(input: {
  uploadId: string;
  chunkIndex: number;
  bytes: Buffer;
  existingSession?: UploadSessionRow;
}): Promise<{ received_bytes: number; next_chunk_index: number }> {
  if (!input.existingSession) {
    await ensureUploadSessionsSchema();
  }

  const session = input.existingSession ?? (await getUploadSession(input.uploadId));
  if (!session || session.status === 'cancelled') {
    throw new Error('UPLOAD_SESSION_NOT_FOUND');
  }
  if (isUploadSessionExpired(session)) {
    await markUploadSessionExpired(input.uploadId);
    throw new Error('UPLOAD_SESSION_EXPIRED');
  }
  if (session.status === 'completed') {
    return {
      received_bytes: Number(session.file_size),
      next_chunk_index: session.total_chunks,
    };
  }

  let storageKey: string | null = null;
  let chunkData: Buffer | null = null;

  // Persist object bytes to durable storage BEFORE committing DB chunk state.
  if (isS3Configured()) {
    storageKey = `temp_uploads/${input.uploadId}/chunk_${input.chunkIndex}`;
    await putObjectFromBuffer(storageKey, input.bytes, 'application/octet-stream');
  } else {
    chunkData = input.bytes;
  }

  return prisma.$transaction(async (tx) => {
    // Lock the parent session row so concurrent / out-of-order pipelined chunk PUTs
    // serialize their progress calculation and never overwrite each other's counts.
    await tx.$queryRawUnsafe(
      `SELECT id FROM upload_sessions WHERE id = $1 FOR UPDATE`,
      input.uploadId
    );

    await tx.$executeRawUnsafe(
      `
      INSERT INTO upload_session_chunks (upload_id, chunk_index, byte_length, storage_key, chunk_data, created_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      ON CONFLICT (upload_id, chunk_index)
      DO UPDATE SET
        byte_length = EXCLUDED.byte_length,
        storage_key = EXCLUDED.storage_key,
        chunk_data = EXCLUDED.chunk_data,
        created_at = NOW()
    `,
      input.uploadId,
      input.chunkIndex,
      input.bytes.length,
      storageKey,
      chunkData
    );

    const chunks = await tx.$queryRawUnsafe<{ chunk_index: number; byte_length: number }[]>(
      `SELECT chunk_index, byte_length FROM upload_session_chunks WHERE upload_id = $1 ORDER BY chunk_index ASC`,
      input.uploadId
    );

    const progress = computeChunkProgress(
      chunks,
      Number(session.file_size),
      session.total_chunks
    );
    const nextStatus = progress.is_ready ? 'ready' : 'in_progress';

    await tx.$executeRawUnsafe(
      `UPDATE upload_sessions
       SET received_bytes = $1,
           next_chunk_index = $2,
           status = $3,
           expires_at = NOW() + INTERVAL '24 hours',
           updated_at = NOW()
       WHERE id = $4 AND status NOT IN ('completed', 'cancelled')`,
      progress.received_bytes,
      progress.next_chunk_index,
      nextStatus,
      input.uploadId
    );

    return {
      received_bytes: progress.received_bytes,
      next_chunk_index: progress.next_chunk_index,
    };
  });
}

export type SessionCompletionCheck =
  | { ok: true; session: UploadSessionRow; progress: ChunkProgressSnapshot }
  | { ok: false; kind: 'expired' }
  | { ok: false; kind: 'forbidden' }
  | { ok: false; kind: 'incomplete'; session: UploadSessionRow; progress: ChunkProgressSnapshot };

export async function validateUploadSessionForCompletion(input: {
  uploadId: string;
  eventId: string;
  callerId: string;
  isAdmin: boolean;
}): Promise<SessionCompletionCheck> {
  const session = await getUploadSession(input.uploadId);
  if (!session || session.event_id !== input.eventId || session.status === 'cancelled') {
    return { ok: false, kind: 'expired' };
  }

  if (session.user_id !== input.callerId && !input.isAdmin) {
    return { ok: false, kind: 'forbidden' };
  }

  if (isUploadSessionExpired(session)) {
    await markUploadSessionExpired(input.uploadId);
    return { ok: false, kind: 'expired' };
  }

  const chunks = await getUploadSessionChunkRows(input.uploadId);
  const progress = computeChunkProgress(
    chunks,
    Number(session.file_size),
    session.total_chunks
  );

  if (!progress.is_ready) {
    return {
      ok: false,
      kind: 'incomplete',
      session,
      progress,
    };
  }

  return {
    ok: true,
    session,
    progress,
  };
}

export async function tryAcquireCompletionLock(uploadId: string): Promise<boolean> {
  await ensureUploadSessionsSchema();
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `UPDATE upload_sessions
     SET status = 'completing', updated_at = NOW()
     WHERE id = $1
       AND (
         status IN ('pending', 'in_progress', 'ready')
         OR (status = 'completing' AND updated_at < NOW() - INTERVAL '60 seconds')
       )
     RETURNING id`,
    uploadId
  );
  return rows.length > 0;
}

export async function releaseCompletionLock(uploadId: string): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE upload_sessions SET status = 'ready', updated_at = NOW() WHERE id = $1 AND status = 'completing'`,
      uploadId
    );
  } catch (err) {
    console.warn('[upload-sessions] releaseCompletionLock warning:', err);
  }
}

export async function assembleUploadSession(uploadId: string): Promise<{
  session: UploadSessionRow;
  buffer: Buffer;
}> {
  await ensureUploadSessionsSchema();

  const session = await getUploadSession(uploadId);
  if (!session || session.status === 'cancelled') {
    throw new Error('UPLOAD_SESSION_NOT_FOUND');
  }
  if (isUploadSessionExpired(session)) {
    await markUploadSessionExpired(uploadId);
    throw new Error('UPLOAD_SESSION_EXPIRED');
  }

  const chunks = await prisma.$queryRawUnsafe<
    { chunk_index: number; byte_length: number; storage_key: string | null; chunk_data: Buffer | null }[]
  >(
    `SELECT chunk_index, byte_length, storage_key, chunk_data FROM upload_session_chunks WHERE upload_id = $1 ORDER BY chunk_index ASC`,
    uploadId
  );

  const totalExpected = session.total_chunks;
  if (chunks.length < totalExpected) {
    throw new Error(`INCOMPLETE_CHUNKS: received ${chunks.length} of ${totalExpected}`);
  }

  // Ensure all chunks 0..totalExpected-1 exist, then fetch S3 objects in bounded batches of 6
  const chunkMap = new Map(chunks.map((c) => [c.chunk_index, c]));
  const orderedChunks = [];
  for (let i = 0; i < totalExpected; i++) {
    const chunk = chunkMap.get(i);
    if (!chunk) {
      throw new Error(`MISSING_CHUNK: chunk ${i} is missing`);
    }
    orderedChunks.push({ index: i, chunk });
  }

  const buffers: Buffer[] = new Array(totalExpected);
  for (let start = 0; start < orderedChunks.length; start += 6) {
    const batch = orderedChunks.slice(start, start + 6);
    await Promise.all(
      batch.map(async ({ index, chunk }) => {
        if (chunk.storage_key) {
          const obj = await getObjectBuffer(chunk.storage_key);
          if (!obj) {
            throw new Error(`CHUNK_STORAGE_ERROR: unable to fetch ${chunk.storage_key}`);
          }
          buffers[index] = obj.buffer;
        } else if (chunk.chunk_data) {
          buffers[index] = chunk.chunk_data;
        } else {
          throw new Error(`CHUNK_CORRUPT: chunk ${index} has neither storage_key nor chunk_data`);
        }
      })
    );
  }

  const assembled = Buffer.concat(buffers);
  if (assembled.length !== Number(session.file_size)) {
    throw new Error(
      `SIZE_MISMATCH: expected ${session.file_size} bytes but assembled ${assembled.length} bytes`
    );
  }

  return {
    session,
    buffer: assembled,
  };
}

export interface PersistedUploadSessionMedia {
  session: UploadSessionRow;
  mediaKind: 'image' | 'video';
  mediaUrl: string;
  storageKey: string;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
}

async function deleteKeysInBatches(keys: string[], batchSize: number = 15): Promise<void> {
  for (let i = 0; i < keys.length; i += batchSize) {
    const slice = keys.slice(i, i + batchSize);
    await Promise.all(slice.map((k) => deleteObjectByKey(k).catch(() => null)));
  }
}

/**
 * Persist an upload session's concatenated chunk bytes bit-for-bit without transcoding,
 * compression, or 10 MB / 50 MB size limits. Streams via S3 Multipart Upload when
 * stored on S3 and larger than 16 MiB so large original videos (80-200+ MiB) keep RAM bounded.
 */
export async function persistAssembledUploadSession(input: {
  uploadId: string;
  prefix: string;
  projectRoot: string;
  expectedKind?: 'image' | 'video';
}): Promise<PersistedUploadSessionMedia> {
  await ensureUploadSessionsSchema();

  const session = await getUploadSession(input.uploadId);
  if (!session || session.status === 'cancelled') {
    throw new Error('UPLOAD_SESSION_NOT_FOUND');
  }
  if (isUploadSessionExpired(session)) {
    await markUploadSessionExpired(input.uploadId);
    throw new Error('UPLOAD_SESSION_EXPIRED');
  }

  const mediaKind = getMediaKind(session.content_type);
  if (mediaKind !== 'image' && mediaKind !== 'video') {
    throw new Error(`BAD_CONTENT_TYPE:${session.content_type}`);
  }
  if (input.expectedKind && mediaKind !== input.expectedKind) {
    throw new Error(`BAD_CONTENT_TYPE:${session.content_type}`);
  }

  const fileSize = Number(session.file_size);

  if (isS3Configured() && fileSize > STREAMING_ASSEMBLY_THRESHOLD_BYTES) {
    const chunks = await prisma.$queryRawUnsafe<
      { chunk_index: number; byte_length: number; storage_key: string | null; chunk_data: Buffer | null }[]
    >(
      `SELECT chunk_index, byte_length, storage_key, chunk_data FROM upload_session_chunks WHERE upload_id = $1 ORDER BY chunk_index ASC`,
      input.uploadId
    );

    const totalExpected = session.total_chunks;
    if (chunks.length < totalExpected) {
      throw new Error(`INCOMPLETE_CHUNKS: received ${chunks.length} of ${totalExpected}`);
    }

    const chunkMap = new Map(chunks.map((c) => [c.chunk_index, c]));
    const orderedChunks: Array<{
      chunk_index: number;
      byte_length: number;
      storage_key: string | null;
      chunk_data: Buffer | null;
    }> = [];
    let totalDeclared = 0;
    for (let i = 0; i < totalExpected; i++) {
      const chunk = chunkMap.get(i);
      if (!chunk) {
        throw new Error(`MISSING_CHUNK: chunk ${i} is missing`);
      }
      totalDeclared += Number(chunk.byte_length);
      orderedChunks.push(chunk);
    }
    if (totalDeclared !== fileSize) {
      throw new Error(`SIZE_MISMATCH: expected ${fileSize} bytes but chunks sum to ${totalDeclared} bytes`);
    }

    const fetchChunkBytes = async (c: (typeof orderedChunks)[number]): Promise<Buffer> => {
      if (c.storage_key) {
        const obj = await getObjectBuffer(c.storage_key);
        if (!obj) {
          throw new Error(`CHUNK_STORAGE_ERROR: unable to fetch ${c.storage_key}`);
        }
        return obj.buffer;
      }
      if (c.chunk_data) {
        return c.chunk_data;
      }
      throw new Error(`CHUNK_CORRUPT: chunk ${c.chunk_index} has neither storage_key nor chunk_data`);
    };

    const mimeType = (session.content_type || '').split(';')[0].trim().toLowerCase();
    const storageKey = generateS3Key(input.prefix, mimeType);
    const multipartUploadId = await createMultipartUpload(storageKey, mimeType);
    const partBatches = buildMultipartPartBatches(orderedChunks);
    const uploadedParts: Array<{ PartNumber: number; ETag: string }> = [];
    let totalAssembled = 0;
    let size: { width: number; height: number } | null = null;

    try {
      for (let batchIdx = 0; batchIdx < partBatches.length; batchIdx++) {
        const batch = partBatches[batchIdx]!;
        const batchBuffers = await Promise.all(batch.map((c) => fetchChunkBytes(c)));
        if (batchIdx === 0 && batchBuffers[0]) {
          size = readMediaDimensions(batchBuffers[0], mediaKind);
        }
        const partBuffer =
          batchBuffers.length === 1 ? batchBuffers[0]! : Buffer.concat(batchBuffers);
        totalAssembled += partBuffer.length;
        const part = await uploadMultipartPart(
          storageKey,
          multipartUploadId,
          batchIdx + 1,
          partBuffer
        );
        uploadedParts.push(part);
      }

      if (totalAssembled !== fileSize) {
        throw new Error(
          `SIZE_MISMATCH: expected ${fileSize} bytes but assembled ${totalAssembled} bytes`
        );
      }

      await completeMultipartUpload(storageKey, multipartUploadId, uploadedParts);
    } catch (err) {
      await abortMultipartUpload(storageKey, multipartUploadId).catch(() => null);
      throw err;
    }

    const ratio = size ? aspectRatio(size.width, size.height) : null;
    return {
      session,
      mediaKind,
      mediaUrl: getStoredObjectUrl(storageKey),
      storageKey,
      width: size?.width ?? null,
      height: size?.height ?? null,
      aspectRatio: ratio,
    };
  }

  const assembled = await assembleUploadSession(input.uploadId);
  const size = readMediaDimensions(assembled.buffer, mediaKind);
  const ratio = size ? aspectRatio(size.width, size.height) : null;
  const saved = await saveUploadedBuffer(assembled.buffer, mediaKind, input.projectRoot, {
    prefix: input.prefix,
    contentType: assembled.session.content_type,
    fileName: assembled.session.filename,
    enforceMaxSize: false,
  });

  return {
    session: assembled.session,
    mediaKind,
    mediaUrl: saved.relativeUrl,
    storageKey: saved.storageKey,
    width: size?.width ?? null,
    height: size?.height ?? null,
    aspectRatio: ratio,
  };
}

export async function cleanupUploadSession(
  uploadId: string,
  finalInfo?: { url: string; key: string },
  resultJson?: unknown
): Promise<void> {
  try {
    const chunks = await prisma.$queryRawUnsafe<{ storage_key: string | null }[]>(
      `SELECT storage_key FROM upload_session_chunks WHERE upload_id = $1`,
      uploadId
    );

    const keys = chunks.map((c) => c.storage_key).filter((k): k is string => Boolean(k));
    if (keys.length > 0) {
      await deleteKeysInBatches(keys);
    }

    await prisma.$executeRawUnsafe(`DELETE FROM upload_session_chunks WHERE upload_id = $1`, uploadId);

    const serializedResult = resultJson !== undefined ? JSON.stringify(resultJson) : null;

    if (finalInfo) {
      await prisma.$executeRawUnsafe(
        `UPDATE upload_sessions
         SET status = 'completed',
             completed_at = COALESCE(completed_at, NOW()),
             final_media_url = $1,
             final_storage_key = $2,
             result_json = COALESCE($3::jsonb, result_json),
             updated_at = NOW()
         WHERE id = $4`,
        finalInfo.url,
        finalInfo.key,
        serializedResult,
        uploadId
      );
    } else {
      await prisma.$executeRawUnsafe(
        `UPDATE upload_sessions
         SET status = 'completed',
             completed_at = COALESCE(completed_at, NOW()),
             result_json = COALESCE($1::jsonb, result_json),
             updated_at = NOW()
         WHERE id = $2`,
        serializedResult,
        uploadId
      );
    }
  } catch (error) {
    console.warn('[upload-sessions] cleanupUploadSession warning:', error);
  }
}

export async function cancelUploadSession(
  uploadId: string
): Promise<'not_found' | 'already_completed' | 'cancelled'> {
  await ensureUploadSessionsSchema();
  const session = await getUploadSession(uploadId);
  if (!session || session.status === 'cancelled') {
    return 'not_found';
  }
  if (session.status === 'completed') {
    return 'already_completed';
  }

  const chunks = await prisma.$queryRawUnsafe<{ storage_key: string | null }[]>(
    `SELECT storage_key FROM upload_session_chunks WHERE upload_id = $1`,
    uploadId
  );
  const keys = chunks.map((c) => c.storage_key).filter((k): k is string => Boolean(k));
  if (keys.length > 0) {
    await deleteKeysInBatches(keys);
  }

  await prisma.$executeRawUnsafe(`DELETE FROM upload_session_chunks WHERE upload_id = $1`, uploadId);
  await prisma.$executeRawUnsafe(
    `UPDATE upload_sessions SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND status <> 'completed'`,
    uploadId
  );

  return 'cancelled';
}
