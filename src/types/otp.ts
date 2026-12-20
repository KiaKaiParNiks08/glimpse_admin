/**
 * Shared types for OTP (reusable in server and frontend).
 */

export interface CreateOtpForUserOptions {
  user_id: string;
  expiry_minutes?: number;
  channel?: 'email' | 'sms';
  destination?: string;
  country_code?: string | null;
  event_id?: string | null;
  event_code?: string | null;
  purpose?: 'login' | 'resend' | 'login_change' | 'generic';
}

export interface CreateOtpForUserResult {
  otp?: string;
  expires_at: Date;
  delivery_channel?: 'email' | 'sms';
  destination_masked?: string;
}

export interface VerifyOtpForUserOptions {
  user_id: string;
  otp: string;
}

export type VerifyOtpForUserResult =
  | { success: true }
  | { success: false; reason: 'invalid_or_expired' | 'provider_error'; message?: string };
