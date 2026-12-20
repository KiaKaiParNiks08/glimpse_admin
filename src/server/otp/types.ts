export type OtpDeliveryChannel = 'email' | 'sms';
export type OtpEmailProvider = 'sendgrid' | 'aws_ses';
export type OtpSmsProvider = 'aws_sms';
export type OtpPurpose = 'login' | 'resend' | 'login_change' | 'generic';

export type OtpDiagnosticCategory =
  | 'REQUEST_REJECTED'
  | 'AUTH_FAILED'
  | 'TRIAL_ACCOUNT_RESTRICTION'
  | 'GEO_PERMISSION_REJECTED'
  | 'TRIAL_UNVERIFIED_RECIPIENT'
  | 'SMS_CONFIG_ERROR'
  | 'INVALID_DESTINATION'
  | 'DELIVERY_FAILED'
  | 'PROVIDER_PENDING'
  | 'VERIFIED'
  | 'INVALID_OTP'
  | 'EXPIRED_OTP';

export interface EventBranding {
  eventName: string;
  eventLogo: string | null;
  primaryColor: string;
  secondaryColor: string;
  buttonColor: string;
  backgroundColor: string;
  footerText: string;
}

export interface OtpConfig {
  emailProvider: OtpEmailProvider;
  smsProvider: OtpSmsProvider;
  // SendGrid Email
  sendgridApiKey?: string;
  sendgridFromEmail: string;
  sendgridFromName: string;
  // AWS Credentials & Region
  awsRegion: string;
  awsAccessKeyId?: string;
  awsSecretAccessKey?: string;
  // AWS SES Email (Optional)
  sesFromEmail: string;
  sesFromName: string;
  sesConfigurationSet?: string;
  sesSandbox: boolean;
  // AWS End User Messaging SMS
  smsEnabled: boolean;
  smsSenderId?: string;
  smsOriginationIdentity?: string;
  smsPoolId?: string;
  smsSandbox: boolean;
  smsDltEntityId?: string;
  smsDltTemplateId?: string;
  // OTP Settings
  otpLength: number;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  otpResendCooldownSeconds: number;
  otpHashSecret: string;
  otpAllowTestMode: boolean;
}

export interface SendOtpOptions {
  userId: string;
  channel: OtpDeliveryChannel;
  destination: string; // email address or phone number
  countryCode?: string | null;
  eventId?: string | null;
  eventCode?: string | null;
  ipAddress?: string | null;
  purpose?: OtpPurpose;
}

export interface SendOtpResult {
  requestId: string;
  expiresAt: Date;
  resendAvailableAt: Date;
  deliveryChannel: OtpDeliveryChannel;
  destinationMasked: string;
  otp?: string; // Only populated when OTP_ALLOW_TEST_MODE is true
}

export interface VerifyOtpOptions {
  userId: string;
  otp: string;
  eventId?: string | null;
  purpose?: OtpPurpose;
}

export interface VerifyOtpResult {
  success: boolean;
  reason?:
    | 'invalid'
    | 'expired'
    | 'max_attempts_exceeded'
    | 'not_found'
    | 'already_consumed'
    | 'provider_error';
  remainingAttempts?: number;
  errorMessage?: string;
}

export interface ProviderDeliveryResult {
  success: boolean;
  messageId?: string;
  statusCode?: string;
  providerStatus?: string;
  diagnosticCategory?: OtpDiagnosticCategory;
  errorCode?: string;
  errorMessage?: string;
  safeErrorMessage?: string;
  isSandboxRestriction?: boolean;
}
