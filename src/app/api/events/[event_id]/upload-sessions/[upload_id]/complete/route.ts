import { NextResponse } from 'next/server';
import {
  badRequest,
  forbidden,
  notFound,
  ok,
  serverError,
  unauthorized,
} from '@/lib/api-response';
import { getAdminFromAuthorizationHeader, getUserFromAuthorizationHeader } from '@/lib/jwt';
import { createPost } from '@/server/posts';
import { createEventDayMedia } from '@/server/event-day-media';
import { sessionIdsViewerCanUpload } from '@/server/session-uploaders';
import { ensureEventGuest } from '@/server/event-guests';
import { registerFeedPostMedia } from '@/server/people-media/register';
import { notifyNewPostInEvent } from '@/server/notifications/service';
import {
  cleanupUploadSession,
  getUploadSession,
  markUploadSessionExpired,
  persistAssembledUploadSession,
  releaseCompletionLock,
  tryAcquireCompletionLock,
  validateUploadSessionForCompletion,
  type SessionCompletionCheck,
} from '@/server/upload-sessions';
import {
  buildIncompleteChunksErrorBody,
  isUploadSessionExpired,
  partitionFeedUploadIds,
  partitionSessionUploadIds,
} from '@/server/upload-session-logic';
import { getEventEffectiveFeatures } from '@/server/access';
import prisma from '@/server/prisma';

export const maxDuration = 120;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => runWorker())
  );
  return results;
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
}

function renderValidationFailure(
  uploadId: string,
  check: Exclude<SessionCompletionCheck, { ok: true }>
): NextResponse {
  if (check.kind === 'expired') {
    return notFound('Upload expired. Please try again.');
  }
  if (check.kind === 'forbidden') {
    return forbidden('Not your upload session');
  }
  return NextResponse.json(
    buildIncompleteChunksErrorBody(uploadId, Number(check.session.file_size), check.progress),
    { status: 400 }
  );
}

async function waitForConcurrentCompletion(uploadId: string) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const latest = await getUploadSession(uploadId);
    if (!latest) return { status: 'missing' as const };
    if (latest.status === 'completed') return { status: 'completed' as const, session: latest };
  }
  return { status: 'busy' as const };
}

/**
 * POST /api/events/{event_id}/upload-sessions/{upload_id}/complete
 * Assembles chunked upload sessions and creates domain entities (Feed Post or Session Gallery Media).
 * Never completes partial sessions and is idempotent on repeat calls.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ event_id: string; upload_id: string }> }
) {
  try {
    const user = getUserFromAuthorizationHeader(request);
    const admin = getAdminFromAuthorizationHeader(request);
    if (!user && !admin) return unauthorized('Not authenticated');

    const { event_id, upload_id: primaryUploadId } = await context.params;
    if (!isUuid(event_id) || !primaryUploadId) {
      return badRequest('Invalid event or upload id');
    }
    if (user && user.event_id !== event_id) {
      return forbidden('This login is for a different event');
    }

    const event = await prisma.events.findUnique({
      where: { id: event_id },
      select: { id: true },
    });
    if (!event) return notFound('Event not found');

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return badRequest('Expected JSON body');
    }

    const kind = body.kind;
    const callerId = user ? user.id : admin!.id;
    const isAdmin = Boolean(admin);

    const primarySession = await getUploadSession(primaryUploadId);
    if (!primarySession || primarySession.event_id !== event_id || primarySession.status === 'cancelled') {
      return notFound('Upload expired. Please try again.');
    }
    if (primarySession.user_id !== callerId && !isAdmin) {
      return forbidden('Not your upload session');
    }

    // Idempotent repeat completion: return the previously created entity with 200 without duplicating.
    if (primarySession.status === 'completed') {
      if (kind === 'session_media') {
        const cached = primarySession.result_json ?? { message: 'Upload complete', data: [] };
        return ok(cached, 'Upload complete');
      }
      if (primarySession.result_json) {
        return ok(primarySession.result_json, 200);
      }
      return ok({ message: 'Upload complete' }, 'Upload complete');
    }

    if (isUploadSessionExpired(primarySession)) {
      await markUploadSessionExpired(primaryUploadId);
      return notFound('Upload expired. Please try again.');
    }

    const enabledFeatures = await getEventEffectiveFeatures(event_id);
    const projectRoot = process.cwd();
    const effectiveUserId = user ? user.id : (typeof body.user_id === 'string' && body.user_id) || admin!.id;

    // =========================================================================
    // 1. FEED POST COMPLETION
    // =========================================================================
    if (kind === 'feed_post') {
      if (!enabledFeatures.mobile_feed) {
        return forbidden('Social feed is disabled for this event');
      }

      const rawUploadIds: string[] = Array.isArray(body.upload_ids)
        ? body.upload_ids.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];
      if (rawUploadIds.length === 0) {
        return badRequest('upload_ids must contain at least one upload_id');
      }

      const rawThumbnailUploadId =
        typeof body.thumbnail_upload_id === 'string' && body.thumbnail_upload_id.length > 0
          ? body.thumbnail_upload_id
          : null;

      // Pre-validate every referenced session BEFORE assembling or cleaning up any chunk.
      const allSessionIds = Array.from(
        new Set([...rawUploadIds, ...(rawThumbnailUploadId ? [rawThumbnailUploadId] : [])])
      );
      const sessionPurposes = new Map<string, string>();
      for (const id of allSessionIds) {
        const check = await validateUploadSessionForCompletion({
          uploadId: id,
          eventId: event_id,
          callerId,
          isAdmin,
        });
        if (!check.ok) {
          return renderValidationFailure(id, check);
        }
        sessionPurposes.set(id, check.session.purpose);
      }

      const { mediaUploadIds: uploadIds, thumbnailUploadId } = partitionFeedUploadIds({
        uploadIds: rawUploadIds,
        thumbnailUploadId: rawThumbnailUploadId,
        sessionPurposes,
      });
      if (uploadIds.length === 0) {
        return badRequest('upload_ids must contain at least one media upload_id');
      }

      const locked = await tryAcquireCompletionLock(primaryUploadId);
      if (!locked) {
        const waited = await waitForConcurrentCompletion(primaryUploadId);
        if (waited.status === 'completed') {
          return ok(waited.session.result_json ?? { message: 'Upload complete' }, 200);
        }
        return NextResponse.json(
          { message: 'Upload completion in progress. Please retry.', data: null },
          { status: 409 }
        );
      }

      try {
        await ensureEventGuest({ event_id, user_id: effectiveUserId });

        let videoThumbnail: {
          url: string;
          storageKey: string;
          width: number | null;
          height: number | null;
        } | null = null;

        if (thumbnailUploadId) {
          const savedThumb = await persistAssembledUploadSession({
            uploadId: thumbnailUploadId,
            prefix: 'feed/thumbnails',
            projectRoot,
            expectedKind: 'image',
          });
          videoThumbnail = {
            url: savedThumb.mediaUrl,
            storageKey: savedThumb.storageKey,
            width: savedThumb.width,
            height: savedThumb.height,
          };
        }

        const mediaItems = await mapWithConcurrency(uploadIds, 2, async (upId, idx) => {
          const saved = await persistAssembledUploadSession({
            uploadId: upId,
            prefix: 'feed',
            projectRoot,
          });
          return {
            uploadId: upId,
            media_type: saved.mediaKind,
            media_url: saved.mediaUrl,
            media_width: saved.width,
            media_height: saved.height,
            aspect_ratio: saved.aspectRatio,
            thumbnail_width: saved.mediaKind === 'video' ? videoThumbnail?.width ?? null : null,
            thumbnail_height: saved.mediaKind === 'video' ? videoThumbnail?.height ?? null : null,
            media_order: idx + 1,
            storageKey: saved.storageKey,
            ...(saved.mediaKind === 'video' && videoThumbnail
              ? { thumbnail_url: videoThumbnail.url }
              : {}),
          };
        });

        const rawHeight = body.height;
        const parsedHeight =
          rawHeight !== undefined && rawHeight !== null && rawHeight !== '' ? Number(rawHeight) : null;

        const post = await createPost(
          {
            user_id: effectiveUserId,
            caption: body.caption ? String(body.caption).trim() : undefined,
            status: 'active',
            event_id,
            height: parsedHeight,
          },
          mediaItems.map((item) => ({
            media_type: item.media_type,
            media_url: item.media_url,
            thumbnail_url: item.thumbnail_url ?? null,
            media_width: item.media_width,
            media_height: item.media_height,
            aspect_ratio: item.aspect_ratio,
            thumbnail_width: item.thumbnail_width,
            thumbnail_height: item.thumbnail_height,
            media_order: item.media_order,
          }))
        );

        const storageByOrder = new Map(mediaItems.map((item) => [item.media_order, item.storageKey]));
        try {
          await registerFeedPostMedia({
            eventId: event_id,
            userId: effectiveUserId,
            items: post.post_media.map((item) => ({
              id: item.id,
              media_type: item.media_type,
              media_url: item.media_url,
              storageKey: storageByOrder.get(item.media_order ?? 0) ?? null,
              thumbnailUrl: item.thumbnail_url,
              thumbnailStorageKey: item.media_type === 'video' ? videoThumbnail?.storageKey ?? null : null,
            })),
          });
        } catch (regErr) {
          console.warn('[upload-sessions complete] registerFeedPostMedia failed after post commit:', regErr);
        }

        // Cleanup temporary chunks & store result_json only AFTER post creation succeeded.
        await Promise.all([
          ...mediaItems.map((item) =>
            cleanupUploadSession(
              item.uploadId,
              { url: item.media_url, key: item.storageKey },
              item.uploadId === primaryUploadId ? post : undefined
            )
          ),
          ...(thumbnailUploadId && videoThumbnail
            ? [
                cleanupUploadSession(thumbnailUploadId, {
                  url: videoThumbnail.url,
                  key: videoThumbnail.storageKey,
                }),
              ]
            : []),
        ]);

        // Ensure primaryUploadId holds result_json even if it wasn't listed in uploadIds.
        if (!mediaItems.some((m) => m.uploadId === primaryUploadId)) {
          await cleanupUploadSession(primaryUploadId, undefined, post);
        }

        void notifyNewPostInEvent({
          postId: post.id,
          eventId: event_id,
          authorUserId: effectiveUserId,
        }).catch((err) => console.error('[notifications] notifyNewPostInEvent failed:', err));

        return ok(post, 201);
      } catch (err) {
        await releaseCompletionLock(primaryUploadId);
        if (err instanceof Error && err.message.startsWith('BAD_CONTENT_TYPE:')) {
          return badRequest(
            `Unsupported media content type ${err.message.slice('BAD_CONTENT_TYPE:'.length)}`
          );
        }
        throw err;
      }
    }

    // =========================================================================
    // 2. SESSION MEDIA COMPLETION
    // =========================================================================
    if (kind === 'session_media') {
      if (!enabledFeatures.session_media_upload) {
        return forbidden('Session media upload is disabled for this event');
      }
      const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
      if (!sessionId || !isUuid(sessionId)) {
        return badRequest('Valid session_id UUID is required');
      }

      const session = await prisma.event_sessions.findFirst({
        where: { id: sessionId, event_days: { event_id } },
        select: { id: true, event_day_id: true },
      });
      if (!session) return notFound('Session not found');

      const allowed = await sessionIdsViewerCanUpload([session.id], effectiveUserId);
      if (!allowed.has(session.id) && !isAdmin) {
        return forbidden('You do not have permission to upload to this session');
      }

      const rawUploadIds: string[] = Array.isArray(body.upload_ids)
        ? body.upload_ids.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];
      if (rawUploadIds.length === 0) {
        return badRequest('upload_ids must contain at least one upload_id');
      }

      const rawThumbnailUploadIds: string[] = Array.isArray(body.thumbnail_upload_ids)
        ? body.thumbnail_upload_ids.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];

      // Pre-validate every media and thumbnail upload session BEFORE assembling or deleting anything.
      const allSessionIds = Array.from(new Set([...rawUploadIds, ...rawThumbnailUploadIds]));
      const sessionPurposes = new Map<string, string>();
      for (const id of allSessionIds) {
        const check = await validateUploadSessionForCompletion({
          uploadId: id,
          eventId: event_id,
          callerId,
          isAdmin,
        });
        if (!check.ok) {
          return renderValidationFailure(id, check);
        }
        sessionPurposes.set(id, check.session.purpose);
      }

      const { mediaUploadIds: uploadIds, thumbnailUploadIds } = partitionSessionUploadIds({
        uploadIds: rawUploadIds,
        thumbnailUploadIds: rawThumbnailUploadIds,
        sessionPurposes,
      });
      if (uploadIds.length === 0) {
        return badRequest('upload_ids must contain at least one media upload_id');
      }

      const locked = await tryAcquireCompletionLock(primaryUploadId);
      if (!locked) {
        const waited = await waitForConcurrentCompletion(primaryUploadId);
        if (waited.status === 'completed') {
          return ok(waited.session.result_json ?? { message: 'Upload complete', data: [] }, 'Upload complete');
        }
        return NextResponse.json(
          { message: 'Upload completion in progress. Please retry.', data: null },
          { status: 409 }
        );
      }

      try {
        const savedThumbnails = await mapWithConcurrency(thumbnailUploadIds, 2, async (thumbUpId) => {
          const savedThumb = await persistAssembledUploadSession({
            uploadId: thumbUpId,
            prefix: `events/${event_id}/sessions/${session.id}/thumbnails`,
            projectRoot,
            expectedKind: 'image',
          });
          return { uploadId: thumbUpId, url: savedThumb.mediaUrl, key: savedThumb.storageKey };
        });

        const assembledResults = await mapWithConcurrency(uploadIds, 2, async (upId, i) => {
          const saved = await persistAssembledUploadSession({
            uploadId: upId,
            prefix: `events/${event_id}/sessions/${session.id}`,
            projectRoot,
          });
          return {
            uploadId: upId,
            media_key: saved.storageKey,
            media_url: saved.mediaUrl,
            media_type: saved.mediaKind,
            display_order: i,
          };
        });

        let videoIndex = 0;
        const savedItems = assembledResults.map((item) => {
          let thumbnail_url: string | null = null;
          let thumbnail_key: string | null = null;
          if (item.media_type === 'video' && savedThumbnails[videoIndex]) {
            thumbnail_url = savedThumbnails[videoIndex].url;
            thumbnail_key = savedThumbnails[videoIndex].key;
            videoIndex++;
          }
          return {
            ...item,
            thumbnail_url,
            thumbnail_key,
          };
        });

        const created = await createEventDayMedia(
          savedItems.map((item) => ({
            event_day_id: session.event_day_id,
            event_session_id: session.id,
            media_key: item.media_key,
            media_url: item.media_url,
            media_type: item.media_type,
            thumbnail_url: item.thumbnail_url,
            thumbnail_key: item.thumbnail_key,
            display_order: item.display_order,
            uploaded_by: effectiveUserId,
          }))
        );

        const responsePayload = {
          message: 'Upload complete',
          data: created.map(({ media_key: _key, ...row }) => ({
            ...row,
            can_upload: true,
            can_delete: true,
          })),
        };

        await Promise.all([
          ...assembledResults.map((item) =>
            cleanupUploadSession(
              item.uploadId,
              { url: item.media_url, key: item.media_key },
              item.uploadId === primaryUploadId ? responsePayload : undefined
            )
          ),
          ...savedThumbnails.map((thumb) =>
            cleanupUploadSession(thumb.uploadId, { url: thumb.url, key: thumb.key })
          ),
        ]);

        if (!assembledResults.some((item) => item.uploadId === primaryUploadId)) {
          await cleanupUploadSession(primaryUploadId, undefined, responsePayload);
        }

        return ok(responsePayload, 'Upload complete');
      } catch (err) {
        await releaseCompletionLock(primaryUploadId);
        if (err instanceof Error && err.message.startsWith('BAD_CONTENT_TYPE:')) {
          return badRequest(
            `Unsupported media content type ${err.message.slice('BAD_CONTENT_TYPE:'.length)}`
          );
        }
        throw err;
      }
    }

    return badRequest(`Unknown upload kind "${String(kind)}". Supported: "feed_post", "session_media"`);
  } catch (error) {
    console.error('[POST upload-sessions complete error]', error);
    return serverError('Unable to complete upload session');
  }
}
