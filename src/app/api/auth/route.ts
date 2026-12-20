import { authRequestSchema, parseBody } from '@/lib/validations';
import { ok, serverError, notFound, forbidden, conflict, badRequest } from '@/lib/api-response';
import {
  getRoleByName,
  getVenueContactForEvent,
  findOrCreateGuestUser,
  createOtpForUser,
  ensureEventGuest,
  needsFcmTokenSyncForUser,
  upsertUserDevice,
} from '@/server';
import { getEventByCode } from '@/server/events';
import {
  findReturningUserByDevice,
  isReturningGuest,
  resolveAuthEvent,
  toAuthCategoryFields,
  toPublicEventChoice,
} from '@/server/auth-login';
import { OtpDeliveryError } from '@/server/otp/service';
import {
  DEMO_REVIEWER_EVENT_CODE,
  isDemoReviewerAuthInput,
  normalizeDemoReviewerAuthInput,
} from '@/server/otp/demo-reviewer';
import { createUserJwtToken } from '@/lib/jwt';

const USER_ROLE_NAME = 'user';

export async function POST(request: Request) {
  try {
    const [body, err] = await parseBody(request, authRequestSchema);
    if (err) return err;

    const normalizedInput = normalizeDemoReviewerAuthInput(body);
    const {
      country_code,
      mobile_number,
      event_id,
      email,
      device_type,
      device_id,
      fcm_token,
    } = normalizedInput;
    const event_code =
      normalizedInput.event_code?.trim().toUpperCase() === DEMO_REVIEWER_EVENT_CODE
        ? DEMO_REVIEWER_EVENT_CODE
        : normalizedInput.event_code;
    const isDemoReviewer = isDemoReviewerAuthInput(normalizedInput);

    const rolePromise = getRoleByName(USER_ROLE_NAME);

    const [userRole, eventByCode] = await Promise.all([
      rolePromise,
      event_code ? getEventByCode(event_code) : Promise.resolve(null),
    ]);
    if (!userRole) {
      return serverError('User role not found in system');
    }

    if (event_code && !mobile_number && !email) {
      if (!eventByCode) return notFound('Invalid or unknown event code');
      if (device_id) {
        const returning = await findReturningUserByDevice(eventByCode.id, device_id, userRole.id);
        if (returning) {
          const devStatus = await upsertUserDevice({
            user_id: returning.user_id,
            device_type: device_type || 'android',
            device_id,
            fcm_token,
          });
          const { token, expires_at } = createUserJwtToken({
            user_id: returning.user_id,
            event_id: eventByCode.id,
          });
          return ok(
            {
              user_id: returning.user_id,
              country_code: returning.country_code,
              mobile_number: returning.mobile_number,
              email: returning.email,
              event_id: eventByCode.id,
              event_code: eventByCode.event_code,
              requires_event_selection: false,
              event_count: 1,
              token,
              expires_at,
              needs_fcm_token_sync: !devStatus.has_fcm_token,
              ...toAuthCategoryFields(eventByCode.event_categories),
            },
            'Logged in'
          );
        }
      }
      return ok(
        {
          user_id: null,
          country_code: null,
          mobile_number: null,
          email: null,
          event_id: eventByCode.id,
          event_code: eventByCode.event_code,
          requires_event_selection: false,
          event_count: 1,
          ...toAuthCategoryFields(eventByCode.event_categories),
        },
        'Event code is valid'
      );
    }

    const resolved = event_code
      ? eventByCode
        ? ({ ok: true as const, event: eventByCode })
        : ({ ok: false as const, status: 'not_found' as const, message: 'Invalid or unknown event code' })
      : await resolveAuthEvent({
          event_code,
          event_id,
          email,
          mobile_number,
          user_role_id: userRole.id,
        });

    if (!resolved.ok) {
      if (resolved.status === 'needs_code') return badRequest(resolved.message);
      if (resolved.status === 'choose') {
        const events = resolved.events.map(toPublicEventChoice);
        return ok(
          {
            user_id: null,
            country_code: country_code ?? null,
            mobile_number: mobile_number ?? null,
            email: email ?? null,
            event_id: null,
            is_returning: true,
            requires_event_selection: true,
            allow_new_event_login: true,
            event_count: events.length,
            events,
          },
          'Select an event to continue'
        );
      }
      if (resolved.status === 'forbidden') return forbidden(resolved.message);
      return notFound(resolved.message);
    }

    const event = resolved.event;
    const category = toAuthCategoryFields(event.event_categories);

    try {
      const [createdUser, venue_contact_id] = await Promise.all([
        findOrCreateGuestUser({
          mobile_number,
          country_code,
          user_role_id: userRole.id,
          user_role_name: userRole.name,
          email: email ?? null,
        }),
        getVenueContactForEvent(event.main_venue_id),
      ]);

      const alreadyGuest = await isReturningGuest({
        eventId: event.id,
        mobileNumber: mobile_number,
        email,
        roleId: userRole.id,
      });
      const [deviceStatus] = await Promise.all([
        device_id
          ? upsertUserDevice({
              user_id: createdUser.user_id,
              device_type: device_type || 'android',
              device_id,
              fcm_token,
            })
          : Promise.resolve(null),
        ensureEventGuest({
          event_id: event.id,
          user_id: createdUser.user_id,
          venue_contact_id,
        }),
      ]);

      if (alreadyGuest && !isDemoReviewer) {
        const needs_fcm_token_sync = deviceStatus
          ? !deviceStatus.has_fcm_token
          : await needsFcmTokenSyncForUser(createdUser.user_id);
        const { token, expires_at } = createUserJwtToken({
          user_id: createdUser.user_id,
          event_id: event.id,
        });
        return ok(
          {
            user_id: createdUser.user_id,
            country_code: country_code ?? null,
            mobile_number: mobile_number ?? null,
            email: email ?? null,
            event_id: event.id,
            event_code: event.event_code ?? event_code ?? null,
            requires_event_selection: false,
            event_count: 1,
            token,
            expires_at,
            needs_fcm_token_sync,
            ...category,
          },
          'Logged in'
        );
      }

      const otpChannel = email ? 'email' : 'sms';
      const otpDestination = email || mobile_number || '';
      const otpResult = await createOtpForUser({
        user_id: createdUser.user_id,
        channel: otpChannel,
        destination: otpDestination,
        country_code: country_code ?? null,
        event_id: event.id,
        event_code: event.event_code ?? event_code ?? null,
        purpose: 'login',
      });

      return ok(
        {
          user_id: createdUser.user_id,
          country_code: country_code ?? null,
          mobile_number: mobile_number ?? null,
          email: email ?? null,
          event_id: event.id,
          event_code: event.event_code ?? event_code ?? null,
          requires_event_selection: false,
          event_count: 1,
          ...(otpResult.otp ? { otp: otpResult.otp } : {}),
          delivery_channel: otpResult.delivery_channel ?? otpChannel,
          destination_masked: otpResult.destination_masked ?? null,
          otp_expires_at: otpResult.expires_at.toISOString(),
          ...category,
        },
        createdUser.is_new_user
          ? 'User created, OTP sent; verify to continue'
          : 'OTP sent; verify to continue'
      );
    } catch (e) {
      if (e instanceof OtpDeliveryError) {
        return e.httpStatus >= 500 ? serverError(e.message) : badRequest(e.message);
      }
      if (e instanceof Error) {
        if (e.message === 'MOBILE_REGISTERED_DIFFERENT_ROLE') {
          return forbidden('Mobile number is registered with a different role');
        }
        if (e.message === 'EMAIL_IN_USE') {
          return conflict('This email is already used by another account');
        }
        if (e.message.startsWith('Please wait') || e.message.includes('Too many OTP requests')) {
          return badRequest(e.message);
        }
        if (
          e.message.includes('SendGrid') ||
          e.message.includes('AWS') ||
          e.message.includes('Sandbox') ||
          e.message.includes('Configuration Error') ||
          e.message.includes('SES') ||
          e.message.includes('SMS') ||
          e.message.includes('E.164') ||
          e.message.includes('Invalid international phone') ||
          e.message.includes('Invalid Indian mobile') ||
          e.message.includes('Invalid email address')
        ) {
          return badRequest(e.message);
        }
      }
      throw e;
    }
  } catch (e: unknown) {
    const prismaError = e as { code?: string };
    if (prismaError?.code === 'P2002') {
      return conflict('User or event guest record already exists');
    }
    console.error(e);
    return serverError('Authentication request failed');
  }
}
