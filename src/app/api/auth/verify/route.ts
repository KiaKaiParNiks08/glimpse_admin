import { authVerifyRequestSchema, parseBody } from '@/lib/validations';
import { ok, badRequest, serverError } from '@/lib/api-response';
import { prisma, verifyOtpForUser } from '@/server';
import { createUserJwtToken } from '@/lib/jwt';
import { toAuthCategoryFields } from '@/server/auth-login';
import { getEventEffectiveFeatures } from '@/server/access';
import { needsFcmTokenSyncForUser, upsertUserDevice } from '@/server/user-devices';

type GuestEventRow = {
  event_id: string;
  event_category_id: string | null;
  event_category: string | null;
  event_type: string | null;
};

export async function POST(request: Request) {
  try {
    const [body, err] = await parseBody(request, authVerifyRequestSchema);
    if (err) return err;

    const [result, guestRows] = await Promise.all([
      verifyOtpForUser({
        user_id: body.user_id,
        otp: body.otp,
      }),
      body.event_id
        ? prisma.$queryRaw<GuestEventRow[]>`
            SELECT eg.event_id,
                   ec.id AS event_category_id,
                   ec.name AS event_category,
                   ec.slug AS event_type
            FROM event_guests eg
            JOIN events e ON e.id = eg.event_id
            JOIN event_categories ec ON ec.id = e.category_id
            WHERE eg.user_id = ${body.user_id}::uuid
              AND eg.event_id = ${body.event_id}::uuid
            LIMIT 1
          `
        : prisma.$queryRaw<GuestEventRow[]>`
            SELECT eg.event_id,
                   ec.id AS event_category_id,
                   ec.name AS event_category,
                   ec.slug AS event_type
            FROM event_guests eg
            JOIN events e ON e.id = eg.event_id
            JOIN event_categories ec ON ec.id = e.category_id
            WHERE eg.user_id = ${body.user_id}::uuid
            ORDER BY eg.joined_at DESC NULLS LAST
            LIMIT 1
          `,
    ]);

    if (!result.success) {
      if (result.reason === 'provider_error') {
        return serverError(result.message || 'Unable to verify OTP right now. Please try again.');
      }
      return badRequest('Invalid or expired OTP. Please request a new one.');
    }

    // Lock verified primary login identifier permanently
    await prisma.users.update({
      where: { id: body.user_id },
      data: { is_identifier_locked: true },
    });

    const guest = guestRows[0];
    if (!guest) {
      return badRequest('User event context not found. Please request OTP again.');
    }

    let needs_fcm_token_sync: boolean;
    if (body.device_id) {
      const devStatus = await upsertUserDevice({
        user_id: body.user_id,
        device_type: body.device_type || 'android',
        device_id: body.device_id,
        fcm_token: body.fcm_token,
      });
      needs_fcm_token_sync = !devStatus.has_fcm_token;
    } else {
      needs_fcm_token_sync = await needsFcmTokenSyncForUser(body.user_id);
    }

    const { token, expires_at } = createUserJwtToken({
      user_id: body.user_id,
      event_id: guest.event_id,
    });
    const enabled_features = await getEventEffectiveFeatures(guest.event_id);

    const res = ok(
      {
        user_id: body.user_id,
        event_id: guest.event_id,
        token,
        expires_at,
        enabled_features,
        needs_fcm_token_sync,
        ...toAuthCategoryFields(
          guest.event_category_id && guest.event_category && guest.event_type
            ? { id: guest.event_category_id, name: guest.event_category, slug: guest.event_type }
            : null
        ),
      },
      'OTP verified successfully'
    );
    res.headers.set('Cache-Control', 'no-store');
    return res;
  } catch (e) {
    console.error(e);
    return serverError('OTP verification failed');
  }
}
