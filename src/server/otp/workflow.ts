import { getOtpConfig } from './config.ts';
import {
  generateSecureOtp,
  hashOtp,
  verifyOtpHash,
  maskEmail,
  maskPhone,
  normalizeE164,
  extractCallingCode,
} from './crypto.ts';
import { logOtpDiagnostic, sanitizeProviderErrorMessage } from './diagnostics.ts';
import { DEMO_REVIEWER_OTP, isDemoReviewerDestination } from './demo-reviewer.ts';
import { sendSendGridEmailOtp } from './providers/sendgrid.ts';
import { sendAwsSmsOtp } from './providers/aws-sms.ts';
import type { OtpAuditProviderName } from './audit.ts';
import type {
  EventBranding,
  OtpDeliveryChannel,
  OtpDiagnosticCategory,
  OtpPurpose,
  ProviderDeliveryResult,
  SendOtpOptions,
  SendOtpResult,
  VerifyOtpOptions,
  VerifyOtpResult,
} from './types.ts';

export class OtpDeliveryError extends Error {
  public readonly category: OtpDiagnosticCategory;
  public readonly httpStatus: number;
  public readonly errorCode?: string;

  constructor(
    message: string,
    category: OtpDiagnosticCategory,
    httpStatus = 400,
    errorCode?: string
  ) {
    super(message);
    this.name = 'OtpDeliveryError';
    this.category = category;
    this.httpStatus = httpStatus;
    this.errorCode = errorCode;
  }
}

export interface OtpRecordRow {
  id: string;
  user_id: string;
  otp: string;
  otp_hash: string | null;
  expires_at: Date;
  resend_available_at: Date | null;
  is_verified: boolean | null;
  consumed_at: Date | null;
  attempts: number;
  max_attempts: number;
  delivery_channel: string | null;
  destination_masked: string | null;
  request_id: string | null;
}

export interface OtpVerifyTx {
  findLatestPendingOtp(userId: string): Promise<OtpRecordRow | null>;
  findAuditByRequestId(
    requestId: string
  ): Promise<{ provider: string; provider_message_id: string | null } | null>;
  incrementAttempts(otpId: string, newAttempts: number, expireNow?: Date): Promise<void>;
  markVerified(otpId: string, newAttempts: number, now: Date): Promise<void>;
  invalidateOtherPendingOtps(userId: string, excludeOtpId: string, now: Date): Promise<void>;
}

export interface OtpWorkflowStore {
  findActivePendingOtp(userId: string): Promise<{ id: string; resend_available_at: Date | null } | null>;
  countRecentOtps(userId: string, since: Date): Promise<number>;
  invalidatePendingOtps(userId: string, now: Date): Promise<void>;
  createOtpRecord(data: {
    user_id: string;
    otp: string;
    otp_hash: string;
    expires_at: Date;
    resend_available_at: Date;
    max_attempts: number;
    delivery_channel: OtpDeliveryChannel;
    destination_masked: string;
    destination_country: string | null;
    request_id: string;
  }): Promise<{ id: string }>;
  expireOtpRecord(otpId: string, now: Date): Promise<void>;
  resolveBranding(eventId?: string | null, eventCode?: string | null): Promise<EventBranding>;
  recordAuditAccepted(input: {
    requestId: string;
    otpId?: string | null;
    userId?: string | null;
    eventId?: string | null;
    deliveryChannel: OtpDeliveryChannel;
    destinationMasked: string;
    destinationCountry?: string | null;
    provider: OtpAuditProviderName;
  }): Promise<void>;
  recordAuditRejected(input: {
    requestId: string;
    userId?: string | null;
    eventId?: string | null;
    deliveryChannel: OtpDeliveryChannel;
    destinationMasked: string;
    destinationCountry?: string | null;
    provider: OtpAuditProviderName;
    errorCode: string;
    errorMessage: string;
  }): Promise<void>;
  recordAuditProviderResponse(input: {
    requestId: string;
    status: 'PROVIDER_ACCEPTED' | 'DELIVERY_FAILED';
    providerMessageId?: string | null;
    providerStatusCode?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
  }): Promise<void>;
  recordAuditOutcome(input: {
    requestId?: string | null;
    otpId?: string | null;
    userId?: string | null;
    outcome: 'VERIFIED' | 'FAILED' | 'EXPIRED' | 'MAX_ATTEMPTS_EXCEEDED';
    attemptsCount?: number;
  }): Promise<void>;
  runVerifyTransaction<T>(fn: (tx: OtpVerifyTx) => Promise<T>): Promise<T>;
}

export interface OtpWorkflowRuntime {
  store: OtpWorkflowStore;
  fetchImpl?: typeof fetch;
  generateRequestId?: () => string;
  sendAwsSesEmail?: (input: {
    toEmail: string;
    otp: string;
    branding: EventBranding;
    expiryMinutes: number;
  }) => Promise<ProviderDeliveryResult>;
  sendAwsSms?: (input: {
    destinationPhone: string;
    countryCode?: string | null;
    otp: string;
    brandName?: string;
    expiryMinutes?: number;
  }) => Promise<ProviderDeliveryResult>;
}

function getSafeMaskedPreview(channel: OtpDeliveryChannel, destination: string): string {
  try {
    return channel === 'email' ? maskEmail(destination) : maskPhone(destination);
  } catch {
    return '***';
  }
}

function resolveProviderName(
  channel: OtpDeliveryChannel,
  emailProvider: 'sendgrid' | 'aws_ses'
): OtpAuditProviderName {
  if (channel === 'email') {
    return emailProvider === 'aws_ses' ? 'AWS_SES' : 'SENDGRID';
  }
  return 'AWS_SMS';
}

function classifyConfigError(message: string): OtpDiagnosticCategory {
  const lower = message.toLowerCase();
  if (
    lower.includes('aws_access_key_id') ||
    lower.includes('aws_secret_access_key') ||
    lower.includes('sendgrid_api_key')
  ) {
    return 'AUTH_FAILED';
  }
  return 'SMS_CONFIG_ERROR';
}

export async function sendOtpWorkflow(
  options: SendOtpOptions,
  runtime: OtpWorkflowRuntime
): Promise<SendOtpResult> {
  const config = getOtpConfig();
  const { store, fetchImpl = fetch, generateRequestId } = runtime;
  const { userId, channel, destination, countryCode, eventId, eventCode } = options;
  const purpose: OtpPurpose = options.purpose ?? 'login';
  const requestId = generateRequestId ? generateRequestId() : globalThis.crypto.randomUUID();
  const provider = resolveProviderName(channel, config.emailProvider);
  const previewMasked = getSafeMaskedPreview(channel, destination);
  const isDemoReviewer = isDemoReviewerDestination(channel, destination, countryCode);

  if (!isDemoReviewer) {
    // 1. Enforce Resend Cooldown (60 seconds)
    const activeOtp = await store.findActivePendingOtp(userId);
    if (activeOtp && activeOtp.resend_available_at) {
      const remainingSec = Math.ceil((activeOtp.resend_available_at.getTime() - Date.now()) / 1000);
      if (remainingSec > 0) {
        const msg = `Please wait ${remainingSec} second(s) before requesting a new OTP.`;
        logOtpDiagnostic({
          correlationId: requestId,
          maskedDestination: previewMasked,
          purpose,
          provider,
          outcomeCategory: 'REQUEST_REJECTED',
          providerErrorCode: 'RESEND_COOLDOWN',
          safeErrorMessage: msg,
          timestamp: new Date().toISOString(),
        });
        await store.recordAuditRejected({
          requestId,
          userId,
          eventId: eventId || null,
          deliveryChannel: channel,
          destinationMasked: previewMasked,
          provider,
          errorCode: 'RESEND_COOLDOWN',
          errorMessage: msg,
        });
        throw new OtpDeliveryError(msg, 'REQUEST_REJECTED', 400, 'RESEND_COOLDOWN');
      }
    }

    // 2. Rate Limiting Check (max 10 requests per user in 15 minutes)
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    const recentOtpCount = await store.countRecentOtps(userId, fifteenMinutesAgo);
    if (recentOtpCount >= 10) {
      const msg = 'Too many OTP requests. Please wait a few minutes before trying again.';
      logOtpDiagnostic({
        correlationId: requestId,
        maskedDestination: previewMasked,
        purpose,
        provider,
        outcomeCategory: 'REQUEST_REJECTED',
        providerErrorCode: 'RATE_LIMITED',
        safeErrorMessage: msg,
        timestamp: new Date().toISOString(),
      });
      await store.recordAuditRejected({
        requestId,
        userId,
        eventId: eventId || null,
        deliveryChannel: channel,
        destinationMasked: previewMasked,
        provider,
        errorCode: 'RATE_LIMITED',
        errorMessage: msg,
      });
      throw new OtpDeliveryError(msg, 'REQUEST_REJECTED', 429, 'RATE_LIMITED');
    }
  }

  // 3. Validate & Format Destination
  let destinationMasked = '';
  let destinationCountry: string | null = null;
  let formattedDestination = destination.trim();

  try {
    if (channel === 'email') {
      if (!formattedDestination.includes('@')) {
        throw new Error('Invalid email address destination');
      }
      destinationMasked = maskEmail(formattedDestination);
    } else if (channel === 'sms') {
      formattedDestination = normalizeE164(formattedDestination, countryCode);
      destinationMasked = maskPhone(formattedDestination);
      destinationCountry = extractCallingCode(formattedDestination);
    } else {
      throw new Error(`Unsupported delivery channel: ${channel}`);
    }
  } catch (err: unknown) {
    const safeMsg = err instanceof Error ? err.message : 'Invalid OTP destination';
    logOtpDiagnostic({
      correlationId: requestId,
      maskedDestination: previewMasked,
      purpose,
      provider,
      outcomeCategory: 'REQUEST_REJECTED',
      providerErrorCode: 'INVALID_DESTINATION',
      safeErrorMessage: safeMsg,
      timestamp: new Date().toISOString(),
    });
    await store.recordAuditRejected({
      requestId,
      userId,
      eventId: eventId || null,
      deliveryChannel: channel,
      destinationMasked: previewMasked,
      provider,
      errorCode: 'INVALID_DESTINATION',
      errorMessage: safeMsg,
    });
    throw new OtpDeliveryError(safeMsg, 'REQUEST_REJECTED', 400, 'INVALID_DESTINATION');
  }

  // 4. Resolve Trusted Event Branding Server-Side
  const branding = await store.resolveBranding(eventId, eventCode);

  // 5. Generate Cryptographic 6-digit OTP & HMAC-SHA256 Hash (static 123456 for store review demo account)
  const plainOtp = isDemoReviewer ? DEMO_REVIEWER_OTP : generateSecureOtp(config.otpLength);
  const otpHmacHash = hashOtp(plainOtp, config.otpHashSecret);

  const now = Date.now();
  const expiresAt = new Date(now + config.otpExpiryMinutes * 60 * 1000);
  const resendAvailableAt = new Date(now + config.otpResendCooldownSeconds * 1000);

  // 6. Invalidate previous active unverified OTPs for this user
  await store.invalidatePendingOtps(userId, new Date(now));

  // 7. Store state record in user_otps (never plaintext)
  const createdRecord = await store.createOtpRecord({
    user_id: userId,
    otp: otpHmacHash,
    otp_hash: otpHmacHash,
    expires_at: expiresAt,
    resend_available_at: resendAvailableAt,
    max_attempts: config.otpMaxAttempts,
    delivery_channel: channel,
    destination_masked: destinationMasked,
    destination_country: destinationCountry,
    request_id: requestId,
  });

  // 8. Record audit log: Request Accepted
  await store.recordAuditAccepted({
    requestId,
    otpId: createdRecord.id,
    userId,
    eventId: eventId || null,
    deliveryChannel: channel,
    destinationMasked,
    destinationCountry,
    provider,
  });

  // 9. Dispatch via active provider (SendGrid for Email, AWS End User Messaging for SMS)
  // For the seeded store-review demo account, skip external SMS/email calls and accept static OTP 123456.
  let deliveryResult: ProviderDeliveryResult;
  try {
    if (isDemoReviewer) {
      deliveryResult = {
        success: true,
        messageId: 'demo-review-static-otp',
        statusCode: '200',
        providerStatus: 'accepted',
      };
    } else if (channel === 'email') {
      if (config.emailProvider === 'aws_ses') {
        if (!runtime.sendAwsSesEmail) {
          throw new Error('AWS SES provider not configured');
        }
        deliveryResult = await runtime.sendAwsSesEmail({
          toEmail: formattedDestination,
          otp: plainOtp,
          branding,
          expiryMinutes: config.otpExpiryMinutes,
        });
      } else {
        deliveryResult = await sendSendGridEmailOtp({
          toEmail: formattedDestination,
          otp: plainOtp,
          branding,
          expiryMinutes: config.otpExpiryMinutes,
          fetchImpl,
        });
      }
    } else {
      const smsSender = runtime.sendAwsSms ?? sendAwsSmsOtp;
      deliveryResult = await smsSender({
        destinationPhone: formattedDestination,
        countryCode,
        otp: plainOtp,
        brandName: branding.eventName,
        expiryMinutes: config.otpExpiryMinutes,
      });
    }
  } catch (configOrUnexpectedErr: unknown) {
    const rawMsg =
      configOrUnexpectedErr instanceof Error
        ? configOrUnexpectedErr.message
        : String(configOrUnexpectedErr);
    const category = classifyConfigError(rawMsg);
    const safeMsg =
      category === 'SMS_CONFIG_ERROR'
        ? 'SMS verification service is temporarily misconfigured.'
        : 'OTP delivery service configuration is incomplete.';

    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[OTP Config Hint] ${sanitizeProviderErrorMessage(rawMsg)}`);
    }

    logOtpDiagnostic({
      correlationId: requestId,
      maskedDestination: destinationMasked,
      purpose,
      provider,
      outcomeCategory: category,
      providerErrorCode: 'CONFIG_ERROR',
      safeErrorMessage: safeMsg,
      timestamp: new Date().toISOString(),
    });

    await store.recordAuditProviderResponse({
      requestId,
      status: 'DELIVERY_FAILED',
      errorCode: 'CONFIG_ERROR',
      errorMessage: safeMsg,
    });
    await store.expireOtpRecord(createdRecord.id, new Date());

    throw new OtpDeliveryError(safeMsg, category, 500, 'CONFIG_ERROR');
  }

  // 10. Record provider response and diagnostic log
  if (deliveryResult.success) {
    await store.recordAuditProviderResponse({
      requestId,
      status: 'PROVIDER_ACCEPTED',
      providerMessageId: deliveryResult.messageId,
      providerStatusCode: deliveryResult.statusCode,
    });

    logOtpDiagnostic({
      correlationId: requestId,
      maskedDestination: destinationMasked,
      purpose,
      provider,
      outcomeCategory: 'PROVIDER_PENDING',
      providerMessageId: deliveryResult.messageId ?? null,
      providerStatus: deliveryResult.providerStatus ?? 'accepted',
      timestamp: new Date().toISOString(),
    });
  } else {
    const category = deliveryResult.diagnosticCategory ?? 'DELIVERY_FAILED';
    const safeMsg =
      deliveryResult.safeErrorMessage ||
      deliveryResult.errorMessage ||
      'Unable to deliver verification code. Please try again.';

    await store.recordAuditProviderResponse({
      requestId,
      status: 'DELIVERY_FAILED',
      errorCode: deliveryResult.errorCode,
      errorMessage: safeMsg,
    });

    logOtpDiagnostic({
      correlationId: requestId,
      maskedDestination: destinationMasked,
      purpose,
      provider,
      outcomeCategory: category,
      providerMessageId: deliveryResult.messageId ?? null,
      providerStatus: deliveryResult.providerStatus ?? null,
      providerErrorCode: deliveryResult.errorCode ?? null,
      safeErrorMessage: safeMsg,
      timestamp: new Date().toISOString(),
    });

    await store.expireOtpRecord(createdRecord.id, new Date());

    throw new OtpDeliveryError(safeMsg, category, 400, deliveryResult.errorCode);
  }

  return {
    requestId,
    expiresAt,
    resendAvailableAt,
    deliveryChannel: channel,
    destinationMasked,
    otp: config.otpAllowTestMode ? plainOtp : undefined,
  };
}

export async function verifyOtpWorkflow(
  options: VerifyOtpOptions,
  runtime: OtpWorkflowRuntime
): Promise<VerifyOtpResult> {
  const config = getOtpConfig();
  const { store } = runtime;
  const { userId, otp } = options;

  return await store.runVerifyTransaction(async (tx) => {
    const record = await tx.findLatestPendingOtp(userId);
    const now = new Date();

    if (!record) {
      logOtpDiagnostic({
        correlationId: 'none',
        maskedDestination: 'unknown',
        purpose: 'verify',
        provider: 'LOCAL',
        outcomeCategory: 'INVALID_OTP',
        providerErrorCode: 'OTP_NOT_FOUND',
        safeErrorMessage: 'No active pending OTP found for user',
        timestamp: now.toISOString(),
      });
      await store.recordAuditOutcome({
        userId,
        outcome: 'FAILED',
      });
      return { success: false, reason: 'not_found' };
    }

    const maskedDest = record.destination_masked || 'unknown';
    const correlationId = record.request_id || record.id;
    const audit = record.request_id ? await tx.findAuditByRequestId(record.request_id) : null;
    const provider = audit?.provider || (record.delivery_channel === 'email' ? 'SENDGRID' : 'AWS_SMS');

    if (record.expires_at < now) {
      logOtpDiagnostic({
        correlationId,
        maskedDestination: maskedDest,
        purpose: 'verify',
        provider,
        outcomeCategory: 'EXPIRED_OTP',
        providerErrorCode: 'OTP_EXPIRED',
        safeErrorMessage: 'OTP has expired',
        timestamp: now.toISOString(),
      });
      await store.recordAuditOutcome({
        requestId: record.request_id,
        otpId: record.id,
        outcome: 'EXPIRED',
        attemptsCount: record.attempts,
      });
      return { success: false, reason: 'expired' };
    }

    if (record.attempts >= record.max_attempts) {
      logOtpDiagnostic({
        correlationId,
        maskedDestination: maskedDest,
        purpose: 'verify',
        provider,
        outcomeCategory: 'REQUEST_REJECTED',
        providerErrorCode: 'MAX_ATTEMPTS_EXCEEDED',
        safeErrorMessage: 'Maximum verification attempts exceeded',
        timestamp: now.toISOString(),
      });
      await store.recordAuditOutcome({
        requestId: record.request_id,
        otpId: record.id,
        outcome: 'MAX_ATTEMPTS_EXCEEDED',
        attemptsCount: record.attempts,
      });
      return { success: false, reason: 'max_attempts_exceeded', remainingAttempts: 0 };
    }

    const expectedHash = record.otp_hash || record.otp;
    const isMatch = verifyOtpHash(otp, expectedHash, config.otpHashSecret);

    if (!isMatch) {
      const newAttempts = record.attempts + 1;
      const isNowMax = newAttempts >= record.max_attempts;

      await tx.incrementAttempts(record.id, newAttempts, isNowMax ? now : undefined);

      logOtpDiagnostic({
        correlationId,
        maskedDestination: maskedDest,
        purpose: 'verify',
        provider,
        outcomeCategory: isNowMax ? 'REQUEST_REJECTED' : 'INVALID_OTP',
        providerErrorCode: isNowMax ? 'MAX_ATTEMPTS_EXCEEDED' : 'INVALID_OTP',
        safeErrorMessage: isNowMax ? 'Maximum verification attempts exceeded' : 'Invalid OTP provided',
        timestamp: now.toISOString(),
      });

      await store.recordAuditOutcome({
        requestId: record.request_id,
        otpId: record.id,
        outcome: isNowMax ? 'MAX_ATTEMPTS_EXCEEDED' : 'FAILED',
        attemptsCount: newAttempts,
      });

      return {
        success: false,
        reason: isNowMax ? 'max_attempts_exceeded' : 'invalid',
        remainingAttempts: Math.max(0, record.max_attempts - newAttempts),
      };
    }

    await tx.markVerified(record.id, record.attempts + 1, now);
    await tx.invalidateOtherPendingOtps(userId, record.id, now);

    logOtpDiagnostic({
      correlationId,
      maskedDestination: maskedDest,
      purpose: 'verify',
      provider,
      outcomeCategory: 'VERIFIED',
      timestamp: now.toISOString(),
    });

    await store.recordAuditOutcome({
      requestId: record.request_id,
      otpId: record.id,
      outcome: 'VERIFIED',
      attemptsCount: record.attempts + 1,
    });

    return { success: true };
  });
}
