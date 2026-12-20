import { normalizeE164 } from './crypto.ts';
import type { OtpDeliveryChannel } from './types.ts';

export const DEMO_REVIEWER_EMAIL = 'default@gmail.com';
export const DEMO_REVIEWER_MOBILE_LOCAL = '9191919191';
export const DEMO_REVIEWER_COUNTRY_CODE = '+91';
export const DEMO_REVIEWER_PHONE_E164 = '+919191919191';
export const DEMO_REVIEWER_EVENT_CODE = 'SAMPLE';
export const DEMO_REVIEWER_OTP = '123456';

/**
 * Return true when the supplied email matches the seeded Play/App Store reviewer account.
 */
export function isDemoReviewerEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === DEMO_REVIEWER_EMAIL;
}

/**
 * Return true when the supplied mobile number resolves to the seeded reviewer phone (+91 9191919191).
 */
export function isDemoReviewerPhone(phone?: string | null, defaultCountryCode?: string | null): boolean {
  if (!phone || !phone.trim()) return false;
  try {
    return normalizeE164(phone, defaultCountryCode) === DEMO_REVIEWER_PHONE_E164;
  } catch {
    return false;
  }
}

/**
 * Return true when an OTP request targets the seeded reviewer account on either channel.
 */
export function isDemoReviewerDestination(
  channel: OtpDeliveryChannel,
  destination?: string | null,
  defaultCountryCode?: string | null
): boolean {
  if (!destination) return false;
  if (channel === 'email') {
    return isDemoReviewerEmail(destination);
  }
  return isDemoReviewerPhone(destination, defaultCountryCode);
}

/**
 * Return true when a guest auth payload identifies the seeded Play/App Store reviewer account.
 */
export function isDemoReviewerAuthInput(input: {
  email?: string | null;
  mobile_number?: string | null;
  country_code?: string | null;
}): boolean {
  return (
    isDemoReviewerEmail(input.email) ||
    isDemoReviewerPhone(input.mobile_number, input.country_code)
  );
}

/**
 * Canonicalize reviewer phone/email fields so lookup matches the single seeded user row
 * regardless of formatting (e.g. "+91 9191919191", "919191919191", or "9191919191").
 */
export function normalizeDemoReviewerAuthInput<
  T extends { email?: string; mobile_number?: string; country_code?: string },
>(input: T): T {
  const next = { ...input };
  if (next.email && isDemoReviewerEmail(next.email)) {
    next.email = DEMO_REVIEWER_EMAIL;
  }
  if (next.mobile_number && isDemoReviewerPhone(next.mobile_number, next.country_code)) {
    next.country_code = DEMO_REVIEWER_COUNTRY_CODE;
    next.mobile_number = DEMO_REVIEWER_MOBILE_LOCAL;
  }
  return next;
}
