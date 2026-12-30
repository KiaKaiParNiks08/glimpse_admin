import { z } from 'zod';
import {
  badRequest,
  forbidden,
  notFound,
  ok,
  serverError,
  unauthorized,
  unsupportedMediaType,
} from '@/lib/api-response';
import { getAdminFromAuthorizationHeader, getUserFromAuthorizationHeader } from '@/lib/jwt';
import { uuidSchema } from '@/lib/validations/common';
import { parseParams } from '@/lib/validations';
import { getMediaKind, resolveUploadMime, validateMediaFile } from '@/lib/upload';
import { createUploadSession } from '@/server/upload-sessions';
import { getEventEffectiveFeatures } from '@/server/access';
import prisma from '@/server/prisma';

const paramsSchema = z.object({
  event_id: uuidSchema,
});

const createUploadSessionSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  file_size: z.coerce.number().int().min(1),
  content_type: z.string().trim().min(1).max(100),
  purpose: z.enum(['feed_media', 'feed_thumbnail', 'session_media', 'session_thumbnail']),
  meta: z.record(z.string(), z.unknown()).optional(),
});

/**
 * POST /api/events/{event_id}/upload-sessions
 * Initializes a new chunked upload session for a file.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ event_id: string }> }
) {
  try {
    const [params, pathErr] = parseParams(await context.params, paramsSchema);
    if (pathErr) return pathErr;

    const user = getUserFromAuthorizationHeader(request);
    const admin = getAdminFromAuthorizationHeader(request);
    if (!user && !admin) return unauthorized('Not authenticated');

    if (user && user.event_id !== params.event_id) {
      return forbidden('This login is for a different event');
    }

    const event = await prisma.events.findUnique({
      where: { id: params.event_id },
      select: { id: true },
    });
    if (!event) return notFound('Event not found');

    let bodyJson: unknown;
    try {
      bodyJson = await request.json();
    } catch {
      return badRequest('Expected JSON body');
    }

    const parsed = createUploadSessionSchema.safeParse(bodyJson);
    if (!parsed.success) {
      return badRequest('Invalid upload session parameters', parsed.error.flatten().fieldErrors);
    }

    const resolvedMime = resolveUploadMime(parsed.data.content_type, parsed.data.filename);
    const kind = getMediaKind(resolvedMime);
    if (!kind || kind === 'pdf') {
      return unsupportedMediaType(
        `Unsupported media type: ${parsed.data.content_type}. Allowed: images (JPEG, PNG, GIF, WebP, HEIC, HEIF) and videos (MP4, WebM, MOV, MKV, 3GP).`
      );
    }

    if (
      (parsed.data.purpose === 'session_thumbnail' || parsed.data.purpose === 'feed_thumbnail') &&
      kind !== 'image'
    ) {
      return unsupportedMediaType(
        `Unsupported thumbnail media type: ${parsed.data.content_type}. Thumbnails must be an image (JPEG, PNG, GIF, WebP, HEIC, HEIF).`
      );
    }

    const sizeError = validateMediaFile(
      { type: resolvedMime, size: parsed.data.file_size },
      kind,
      { enforceMaxSize: false }
    );
    if (sizeError) {
      return badRequest(sizeError);
    }

    const features = await getEventEffectiveFeatures(params.event_id);
    if (
      (parsed.data.purpose === 'session_media' || parsed.data.purpose === 'session_thumbnail') &&
      !features.session_media_upload
    ) {
      return forbidden('Session media upload is disabled for this event');
    }
    if (
      (parsed.data.purpose === 'feed_media' || parsed.data.purpose === 'feed_thumbnail') &&
      !features.mobile_feed
    ) {
      return forbidden('Feed is disabled for this event');
    }

    const session = await createUploadSession({
      userId: user ? user.id : admin!.id,
      eventId: params.event_id,
      filename: parsed.data.filename,
      fileSizeBytes: parsed.data.file_size,
      contentType: resolvedMime,
      purpose: parsed.data.purpose,
      meta: parsed.data.meta,
    });

    return ok(
      {
        upload_id: session.upload_id,
        chunk_size: session.chunk_size,
        next_chunk_index: session.next_chunk_index,
        data: {
          upload_id: session.upload_id,
          chunk_size: session.chunk_size,
        },
      },
      'Upload session created'
    );
  } catch (error) {
    console.error('[POST upload-sessions]', error);
    return serverError('Unable to create upload session');
  }
}
