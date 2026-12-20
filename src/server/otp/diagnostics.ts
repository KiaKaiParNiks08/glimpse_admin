import type { OtpDiagnosticCategory, OtpPurpose } from './types.ts';

export interface OtpDiagnosticEvent {
  correlationId: string;
  maskedDestination: string;
  purpose: OtpPurpose | 'verify';
  provider: string;
  outcomeCategory: OtpDiagnosticCategory;
  providerMessageId?: string | null;
  providerStatus?: string | null;
  providerErrorCode?: string | null;
  safeErrorMessage?: string | null;
  timestamp: string;
}

/**
 * Strip AWS access keys, SendGrid keys, Bearer/Basic credentials, and ARNs
 * so diagnostic logs and client-facing errors never expose sensitive credentials.
 */
export function sanitizeProviderErrorMessage(raw: string): string {
  return raw
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[REDACTED_AWS_KEY]')
    .replace(/SG\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g, '[REDACTED_KEY]')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 300);
}

export interface ClassifiedProviderError {
  category: OtpDiagnosticCategory;
  errorCode: string;
  safeUserMessage: string;
  developerHint: string;
  isSandboxRestriction: boolean;
}

/**
 * Map AWS End User Messaging SMS exceptions into safe application errors
 * and structured diagnostic categories.
 */
export function classifyAwsSmsError(input: {
  errorCode: string;
  rawMessage: string;
  maskedDestination?: string;
  awsRegion?: string;
}): ClassifiedProviderError {
  const errCode = input.errorCode || 'SMS_DELIVERY_ERROR';
  const rawLower = (input.rawMessage || '').toLowerCase();
  const masked = input.maskedDestination || 'destination';

  if (
    rawLower.includes('not verified in the sms sandbox') ||
    rawLower.includes('not verified in the sandbox') ||
    rawLower.includes('is not verified in this account') ||
    rawLower.includes('destination phone number is not verified')
  ) {
    return {
      category: 'TRIAL_UNVERIFIED_RECIPIENT',
      errorCode: errCode,
      safeUserMessage:
        'This phone number cannot receive sandbox verification SMS yet. Please verify the number or contact support.',
      developerHint: `AWS SMS Sandbox Restriction: Destination ${masked} is not verified in AWS End User Messaging SMS sandbox.`,
      isSandboxRestriction: true,
    };
  }

  if (
    errCode === 'InvalidClientTokenId' ||
    errCode === 'SignatureDoesNotMatch' ||
    errCode === 'UnrecognizedClientException' ||
    errCode === 'AccessDeniedException' ||
    rawLower.includes('access denied') ||
    rawLower.includes('not authorized')
  ) {
    return {
      category: 'AUTH_FAILED',
      errorCode: errCode,
      safeUserMessage: 'SMS verification service authentication failed. Please try again later.',
      developerHint: `AWS SMS Auth/IAM Error (${errCode}) in region "${
        input.awsRegion || 'us-east-1'
      }": Ensure IAM user has "sms-voice:SendTextMessage" permission and valid credentials.`,
      isSandboxRestriction: false,
    };
  }

  if (
    rawLower.includes('country') ||
    rawLower.includes('geo') ||
    rawLower.includes('spend limit') ||
    rawLower.includes('monthly account spend limit') ||
    rawLower.includes('destination country')
  ) {
    return {
      category: 'GEO_PERMISSION_REJECTED',
      errorCode: errCode,
      safeUserMessage:
        'SMS delivery to this country/region is currently restricted. Please try email login or contact support.',
      developerHint: `AWS SMS Geo/Spend Restriction for ${masked} (${errCode}): ${sanitizeProviderErrorMessage(
        input.rawMessage
      )}`,
      isSandboxRestriction: false,
    };
  }

  if (
    errCode === 'ResourceNotFoundException' ||
    rawLower.includes('origination identity') ||
    rawLower.includes('sender id') ||
    rawLower.includes('pool')
  ) {
    return {
      category: 'SMS_CONFIG_ERROR',
      errorCode: errCode,
      safeUserMessage: 'SMS verification service is temporarily misconfigured.',
      developerHint: `AWS SMS Configuration Error (${errCode}): Check AWS_SMS_ORIGINATION_IDENTITY, AWS_SMS_POOL_ID, or AWS_SMS_SENDER_ID in region "${
        input.awsRegion || 'us-east-1'
      }".`,
      isSandboxRestriction: false,
    };
  }

  if (
    errCode === 'ValidationException' ||
    rawLower.includes('invalid phone') ||
    rawLower.includes('destinationphonenumber')
  ) {
    return {
      category: 'INVALID_DESTINATION',
      errorCode: errCode,
      safeUserMessage: 'Invalid mobile number format. Please enter a valid mobile number with country code.',
      developerHint: `AWS SMS Validation Error for ${masked}: ${sanitizeProviderErrorMessage(
        input.rawMessage
      )}`,
      isSandboxRestriction: false,
    };
  }

  return {
    category: 'DELIVERY_FAILED',
    errorCode: errCode,
    safeUserMessage: 'Unable to send SMS verification code right now. Please try again.',
    developerHint: `AWS SMS Failure (${errCode}): ${sanitizeProviderErrorMessage(input.rawMessage)}`,
    isSandboxRestriction: false,
  };
}

/**
 * Emit structured, credential-safe diagnostic log for every OTP request and outcome.
 */
export function logOtpDiagnostic(event: OtpDiagnosticEvent): void {
  const payload = {
    type: 'OTP_DIAGNOSTIC',
    correlationId: event.correlationId,
    maskedDestination: event.maskedDestination,
    purpose: event.purpose,
    provider: event.provider,
    outcomeCategory: event.outcomeCategory,
    providerMessageId: event.providerMessageId ?? null,
    providerStatus: event.providerStatus ?? null,
    providerErrorCode: event.providerErrorCode ?? null,
    safeErrorMessage: event.safeErrorMessage
      ? sanitizeProviderErrorMessage(event.safeErrorMessage)
      : null,
    timestamp: event.timestamp,
  };

  const isError =
    event.outcomeCategory !== 'PROVIDER_PENDING' && event.outcomeCategory !== 'VERIFIED';

  if (isError) {
    console.warn('[OTP Diagnostic]', JSON.stringify(payload));
  } else {
    console.info('[OTP Diagnostic]', JSON.stringify(payload));
  }
}
