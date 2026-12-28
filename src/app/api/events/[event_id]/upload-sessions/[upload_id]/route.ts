import { badRequest, forbidden, notFound, ok, serverError, unauthorized } from '@/lib/api-response';
import { getAdminFromAuthorizationHeader, getUserFromAuthorizationHeader } from '@/lib/jwt';
import { getUploadSessionStatusDetails } from '@/server/upload-sessions';

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
}

/**
 * GET /api/events/{event_id}/upload-sessions/{upload_id}
 * Returns authoritative upload session progress and remaining expected chunks.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ event_id: string; upload_id: string }> }
) {
  try {
    const user = getUserFromAuthorizationHeader(request);
    const admin = getAdminFromAuthorizationHeader(request);
    if (!user && !admin) return unauthorized('Not authenticated');

    const { event_id, upload_id } = await context.params;
    if (!isUuid(event_id) || !upload_id) {
      return badRequest('Invalid event or upload id');
    }

    if (user && user.event_id !== event_id) {
      return forbidden('This login is for a different event');
    }

    const details = await getUploadSessionStatusDetails(upload_id);
    if (!details || details.session.event_id !== event_id) {
      return notFound('Upload session not found');
    }

    const callerId = user ? user.id : admin!.id;
    if (details.session.user_id !== callerId && !admin) {
      return forbidden('Not your upload session');
    }

    const isCompleted = details.status === 'completed';

    return ok({
      upload_id: details.session.id,
      status: details.status,
      filename: details.session.filename,
      purpose: details.session.purpose,
      file_size: Number(details.session.file_size),
      chunk_size: details.session.chunk_size,
      received_bytes: isCompleted ? Number(details.session.file_size) : details.progress.received_bytes,
      expected_chunks: details.session.total_chunks,
      received_chunk_indexes: isCompleted
        ? Array.from({ length: details.session.total_chunks }, (_, idx) => idx)
        : details.progress.received_chunk_indexes,
      next_chunk_index: isCompleted
        ? details.session.total_chunks
        : details.progress.next_chunk_index,
      expires_at: details.expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('[GET upload-session status]', error);
    return serverError('Unable to fetch upload session status');
  }
}
