import { NextResponse } from 'next/server';
import { badRequest, forbidden, notFound, serverError, unauthorized } from '@/lib/api-response';
import { getAdminFromAuthorizationHeader, getUserFromAuthorizationHeader } from '@/lib/jwt';
import {
  getUploadSession,
  markUploadSessionExpired,
  MAX_CHUNK_SIZE,
  saveUploadChunk,
} from '@/server/upload-sessions';
import {
  getExpectedChunkLength,
  isUploadSessionExpired,
  parseOptionalContentLength,
} from '@/server/upload-session-logic';

export const maxDuration = 120;

const CHUNK_READ_TIMEOUT_MS = 85_000;

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
}

async function readWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('CHUNK_READ_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readChunkBodyBounded(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Buffer } | { ok: false; status: 408 | 413; message: string }> {
  const deadline = Date.now() + CHUNK_READ_TIMEOUT_MS;
  if (!request.body) {
    try {
      const ab = await readWithTimeout(request.arrayBuffer(), CHUNK_READ_TIMEOUT_MS);
      if (ab.byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          message: `Chunk size ${ab.byteLength} bytes exceeds maximum allowed ${maxBytes} bytes`,
        };
      }
      return { ok: true, bytes: Buffer.from(ab) };
    } catch (err) {
      if (err instanceof Error && err.message === 'CHUNK_READ_TIMEOUT') {
        return { ok: false, status: 408, message: 'Timed out while receiving chunk payload' };
      }
      throw err;
    }
  }

  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await reader.cancel().catch(() => null);
        return { ok: false, status: 408, message: 'Timed out while receiving chunk payload' };
      }
      const { done, value } = await readWithTimeout(reader.read(), remaining);
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => null);
        return {
          ok: false,
          status: 413,
          message: `Chunk size exceeds maximum allowed ${maxBytes} bytes`,
        };
      }
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'CHUNK_READ_TIMEOUT') {
      await reader.cancel().catch(() => null);
      return { ok: false, status: 408, message: 'Timed out while receiving chunk payload' };
    }
    throw err;
  } finally {
    reader.releaseLock();
  }

  return { ok: true, bytes: Buffer.concat(parts, total) };
}

/**
 * PUT /api/events/{event_id}/upload-sessions/{upload_id}/chunks/{chunk_index}
 * Uploads a single raw binary chunk (application/octet-stream).
 * Persists bytes to durable storage and commits DB progress before returning 200.
 * Idempotent: re-sending the same chunk_index overwrites/keeps without double counting.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ event_id: string; upload_id: string; chunk_index: string }> }
) {
  try {
    const user = getUserFromAuthorizationHeader(request);
    const admin = getAdminFromAuthorizationHeader(request);
    if (!user && !admin) return unauthorized('Not authenticated');

    const { event_id, upload_id, chunk_index } = await context.params;
    if (!isUuid(event_id) || !upload_id) {
      return badRequest('Invalid event or upload id');
    }

    if (user && user.event_id !== event_id) {
      return forbidden('This login is for a different event');
    }

    if (!/^\d+$/.test(chunk_index)) {
      return badRequest('chunk_index must be a non-negative integer');
    }
    const chunkIdx = Number.parseInt(chunk_index, 10);
    if (!Number.isFinite(chunkIdx) || chunkIdx < 0) {
      return badRequest('chunk_index must be a non-negative integer');
    }

    const session = await getUploadSession(upload_id);
    if (!session || session.event_id !== event_id || session.status === 'cancelled') {
      return notFound('Upload expired. Please try again.');
    }

    const callerId = user ? user.id : admin!.id;
    if (session.user_id !== callerId && !admin) {
      return forbidden('Not your upload session');
    }

    if (isUploadSessionExpired(session)) {
      await markUploadSessionExpired(upload_id);
      return notFound('Upload expired. Please try again.');
    }

    if (chunkIdx >= session.total_chunks) {
      return badRequest(`chunk_index ${chunkIdx} exceeds total_chunks ${session.total_chunks}`);
    }

    if (session.status === 'completed') {
      return NextResponse.json({
        received_bytes: Number(session.file_size),
        next_chunk_index: session.total_chunks,
      });
    }

    const contentLengthCheck = parseOptionalContentLength(
      request.headers.get('content-length'),
      MAX_CHUNK_SIZE
    );
    if (contentLengthCheck.present && !contentLengthCheck.ok) {
      if (contentLengthCheck.status === 413) {
        return NextResponse.json(
          { message: contentLengthCheck.message, data: null },
          { status: 413 }
        );
      }
      return badRequest(contentLengthCheck.message);
    }

    const bodyResult = await readChunkBodyBounded(request, MAX_CHUNK_SIZE);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { message: bodyResult.message, data: null },
        { status: bodyResult.status }
      );
    }
    const bytes = bodyResult.bytes;

    if (bytes.length === 0) {
      return badRequest('Chunk payload is empty');
    }

    if (contentLengthCheck.present && contentLengthCheck.ok && bytes.length !== contentLengthCheck.value) {
      return badRequest(
        `Incomplete chunk payload: expected ${contentLengthCheck.value} bytes from Content-Length, received ${bytes.length}`
      );
    }

    const expectedSliceLength = getExpectedChunkLength(
      Number(session.file_size),
      session.chunk_size,
      chunkIdx
    );
    if (expectedSliceLength > 0 && bytes.length !== expectedSliceLength) {
      return badRequest(
        `Invalid chunk size for chunk ${chunkIdx}: expected ${expectedSliceLength} bytes, got ${bytes.length}`
      );
    }

    const result = await saveUploadChunk({
      uploadId: upload_id,
      chunkIndex: chunkIdx,
      bytes,
      existingSession: session,
    });

    return NextResponse.json({
      received_bytes: result.received_bytes,
      next_chunk_index: result.next_chunk_index,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'UPLOAD_SESSION_NOT_FOUND' || error.message === 'UPLOAD_SESSION_EXPIRED') {
        return notFound('Upload expired. Please try again.');
      }
    }
    console.error('[PUT upload chunk]', error);
    return serverError('Unable to process chunk');
  }
}
