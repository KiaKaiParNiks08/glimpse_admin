import prisma from '@/server/prisma';
import type {
  CreateOtpForUserOptions,
  CreateOtpForUserResult,
  VerifyOtpForUserOptions,
  VerifyOtpForUserResult,
} from '@/types';
import {
  sendOtpForUser,
  verifyOtpForUser as verifyOtpService,
  generateSecureOtp,
} from './otp/index';

export * from './otp/index';

export type {
  CreateOtpForUserOptions,
  CreateOtpForUserResult,
  VerifyOtpForUserOptions,
  VerifyOtpForUserResult,
} from '@/types';

/** Generate a cryptographically secure 6-digit OTP string */
export function generateOtp(): string {
  return generateSecureOtp(6);
}

/**
 * Creates, securely hashes, records, and dispatches an OTP via Amazon SES (email) or AWS End User Messaging SMS.
 */
export async function createOtpForUser(
  options: CreateOtpForUserOptions
): Promise<CreateOtpForUserResult> {
  const { user_id, channel, destination, country_code, event_id, event_code, purpose } = options;

  let deliveryChannel = channel;
  let targetDestination = destination;
  let targetCountryCode = country_code;
  let targetEventId = event_id;

  // If destination or channel is not specified (e.g. /api/auth/resend), resolve from user & latest OTP
  if (!targetDestination || !deliveryChannel) {
    const [user, lastOtp, latestGuest] = await Promise.all([
      prisma.users.findUnique({
        where: { id: user_id },
        select: {
          email: true,
          mobile_number: true,
          country_code: true,
          primary_login_type: true,
        },
      }),
      prisma.user_otps.findFirst({
        where: { user_id },
        orderBy: { created_at: 'desc' },
        select: { delivery_channel: true },
      }),
      !targetEventId
        ? prisma.event_guests.findFirst({
            where: { user_id },
            orderBy: { joined_at: 'desc' },
            select: { event_id: true },
          })
        : Promise.resolve(null),
    ]);

    if (!user) {
      throw new Error('User not found for OTP dispatch');
    }

    if (!targetEventId && latestGuest?.event_id) {
      targetEventId = latestGuest.event_id;
    }

    const preferredChannel =
      deliveryChannel ||
      (lastOtp?.delivery_channel === 'email' || lastOtp?.delivery_channel === 'sms'
        ? lastOtp.delivery_channel
        : undefined) ||
      (user.primary_login_type === 'email' ? 'email' : user.mobile_number ? 'sms' : 'email');

    if (preferredChannel === 'sms' && user.mobile_number) {
      deliveryChannel = 'sms';
      targetDestination = user.mobile_number;
      targetCountryCode = targetCountryCode || user.country_code;
    } else if (user.email && !user.email.endsWith('@glimps.guest')) {
      deliveryChannel = 'email';
      targetDestination = user.email;
    } else if (user.mobile_number) {
      deliveryChannel = 'sms';
      targetDestination = user.mobile_number;
      targetCountryCode = targetCountryCode || user.country_code;
    } else {
      throw new Error('No valid email address or mobile number found for OTP delivery');
    }
  }

  const result = await sendOtpForUser({
    userId: user_id,
    channel: deliveryChannel,
    destination: targetDestination,
    countryCode: targetCountryCode,
    eventId: targetEventId,
    eventCode: event_code,
    purpose: purpose ?? (!destination || !channel ? 'resend' : 'login'),
  });

  return {
    ...(result.otp ? { otp: result.otp } : {}),
    expires_at: result.expiresAt,
    delivery_channel: result.deliveryChannel,
    destination_masked: result.destinationMasked,
  };
}

/**
 * Verify OTP using secure HMAC hash comparison and transactional state updates.
 */
export async function verifyOtpForUser(
  options: VerifyOtpForUserOptions
): Promise<VerifyOtpForUserResult> {
  const { user_id, otp } = options;
  const res = await verifyOtpService({
    userId: user_id,
    otp,
  });

  if (!res.success) {
    if (res.reason === 'provider_error') {
      return {
        success: false,
        reason: 'provider_error',
        message: res.errorMessage,
      };
    }
    return { success: false, reason: 'invalid_or_expired' };
  }

  return { success: true };
}
