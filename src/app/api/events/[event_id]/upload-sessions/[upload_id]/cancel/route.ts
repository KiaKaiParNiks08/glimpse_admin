import { NextResponse } from 'next/server';
import { badRequest, forbidden, notFound, serverError, unauthorized } from '@/lib/api-response';
import { getAdminFromAuthorizationHeader, getUserFromAuthorizationHeader } from '@/lib/jwt';
import { cancelUploadSession, getUploadSession } from '@/server/upload-sessions';

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
}

/**
 * POST /api/events/{event_id}/upload-sessions/{upload_id}/cancel
 * Cancels an active upload session and deletes temporary chunks without touching completed posts/media.
 */
export async function POST(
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

    const session = await getUploadSession(upload_id);
    if (!session || session.event_id !== event_id || session.status === 'cancelled') {
      return notFound('Upload session not found');
    }

    const callerId = user ? user.id : admin!.id;
    if (session.user_id !== callerId && !admin) {
      return forbidden('Not your upload session');
    }

    const outcome = await cancelUploadSession(upload_id);
    if (outcome === 'not_found') {
      return notFound('Upload session not found');
    }

    return NextResponse.json({
      message: 'Upload cancelled',
      data: { upload_id, status: outcome === 'already_completed' ? 'completed' : 'cancelled' },
    });
  } catch (error) {
    console.error('[POST upload-session cancel]', error);
    return serverError('Unable to cancel upload session');
  }
}
