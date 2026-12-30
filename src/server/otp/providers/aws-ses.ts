import { SESClient, SendEmailCommand, type SendEmailCommandInput } from '@aws-sdk/client-ses';
import { getOtpConfig, validateOtpDeliveryConfig } from '../config.ts';
import type { EventBranding, OtpDiagnosticCategory, ProviderDeliveryResult } from '../types.ts';
import { renderOtpEmail } from '../templates/email-template.ts';
import { sanitizeProviderErrorMessage } from '../diagnostics.ts';

let cachedSesClient: SESClient | null = null;
let cachedClientRegion: string | null = null;

export function getSesClient(): SESClient {
  const config = getOtpConfig();
  if (cachedSesClient && cachedClientRegion === config.awsRegion) {
    return cachedSesClient;
  }

  cachedSesClient = new SESClient({
    region: config.awsRegion,
    credentials:
      config.awsAccessKeyId && config.awsSecretAccessKey
        ? {
            accessKeyId: config.awsAccessKeyId,
            secretAccessKey: config.awsSecretAccessKey,
          }
        : undefined,
    maxAttempts: 3,
  });
  cachedClientRegion = config.awsRegion;

  return cachedSesClient;
}

export interface SendSesEmailOtpInput {
  toEmail: string;
  otp: string;
  branding: EventBranding;
  expiryMinutes?: number;
  clientOverride?: { send: (command: SendEmailCommand) => Promise<{ MessageId?: string }> };
}

/**
 * Send an OTP verification email using Amazon SES HTTP v3 SDK.
 */
export async function sendSesEmailOtp(input: SendSesEmailOtpInput): Promise<ProviderDeliveryResult> {
  const config = getOtpConfig();

  // Validate configuration before dispatching
  validateOtpDeliveryConfig('email');

  const {
    toEmail,
    otp,
    branding,
    expiryMinutes = config.otpExpiryMinutes,
    clientOverride,
  } = input;
  const { subject, html, text } = renderOtpEmail({ otp, branding, expiryMinutes });

  const client = clientOverride ?? getSesClient();

  const sourceHeader = config.sesFromName
    ? `"${config.sesFromName.replace(/"/g, '')}" <${config.sesFromEmail}>`
    : config.sesFromEmail;

  const commandInput: SendEmailCommandInput = {
    Source: sourceHeader,
    Destination: {
      ToAddresses: [toEmail.trim()],
    },
    Message: {
      Subject: {
        Data: subject,
        Charset: 'UTF-8',
      },
      Body: {
        Html: {
          Data: html,
          Charset: 'UTF-8',
        },
        Text: {
          Data: text,
          Charset: 'UTF-8',
        },
      },
    },
    ...(config.sesConfigurationSet ? { ConfigurationSetName: config.sesConfigurationSet } : {}),
  };

  try {
    const response = await client.send(new SendEmailCommand(commandInput));

    return {
      success: true,
      messageId: response.MessageId,
      statusCode: '200',
      providerStatus: 'accepted',
      diagnosticCategory: 'PROVIDER_PENDING',
    };
  } catch (err: unknown) {
    const error = err as { name?: string; message?: string; Code?: string; code?: string };
    const errCode = error.name || error.Code || error.code || 'SES_DELIVERY_ERROR';
    const rawMessage = error.message || String(err);
    const lower = rawMessage.toLowerCase();

    // Sandbox / identity verification handling
    const isUnverifiedIdentity =
      errCode === 'MessageRejected' &&
      (lower.includes('email address is not verified') ||
        lower.includes('not verified') ||
        lower.includes('domain is not verified'));

    let diagnosticCategory: OtpDiagnosticCategory = 'DELIVERY_FAILED';
    let safeUserMessage = 'Unable to send email verification code right now. Please try again.';
    let developerHint = sanitizeProviderErrorMessage(rawMessage);

    if (
      errCode === 'InvalidClientTokenId' ||
      errCode === 'SignatureDoesNotMatch' ||
      errCode === 'AccessDenied' ||
      errCode === 'AccessDeniedException' ||
      errCode === 'UnauthorizedOperation'
    ) {
      diagnosticCategory = 'AUTH_FAILED';
      safeUserMessage = 'Email verification service is temporarily unavailable due to provider authentication.';
      developerHint = `AWS SES Auth/IAM Error (${errCode}): ${sanitizeProviderErrorMessage(rawMessage)}`;
    } else if (isUnverifiedIdentity) {
      diagnosticCategory = 'TRIAL_UNVERIFIED_RECIPIENT';
      safeUserMessage = 'This email address cannot receive sandbox verification emails yet.';
      developerHint = `AWS SES Sandbox/Identity Restriction: Verify sender "${config.sesFromEmail}" (and recipient while in sandbox) in AWS SES (${config.awsRegion}).`;
    } else if (errCode === 'ConfigurationSetDoesNotExistException') {
      diagnosticCategory = 'SMS_CONFIG_ERROR';
      safeUserMessage = 'Email verification service configuration is incomplete.';
      developerHint = `AWS SES Configuration Set "${config.sesConfigurationSet}" does not exist in region "${config.awsRegion}".`;
    }

    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[AWS SES Dev Hint] [${errCode}]: ${developerHint}`);
    }

    return {
      success: false,
      diagnosticCategory,
      errorCode: errCode,
      errorMessage: safeUserMessage,
      safeErrorMessage: safeUserMessage,
      isSandboxRestriction: isUnverifiedIdentity,
    };
  }
}
