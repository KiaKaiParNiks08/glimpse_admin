import {
  PinpointSMSVoiceV2Client,
  SendTextMessageCommand,
  type SendTextMessageCommandInput,
} from '@aws-sdk/client-pinpoint-sms-voice-v2';
import { getOtpConfig, validateOtpDeliveryConfig } from '../config.ts';
import type { ProviderDeliveryResult } from '../types.ts';
import { maskPhone, normalizeE164 } from '../crypto.ts';
import { classifyAwsSmsError } from '../diagnostics.ts';

let cachedSmsClient: PinpointSMSVoiceV2Client | null = null;
let cachedClientRegion: string | null = null;

function getSmsClient(): PinpointSMSVoiceV2Client {
  const config = getOtpConfig();
  if (cachedSmsClient && cachedClientRegion === config.awsRegion) {
    return cachedSmsClient;
  }

  cachedSmsClient = new PinpointSMSVoiceV2Client({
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

  return cachedSmsClient;
}

export interface SendSmsOtpInput {
  destinationPhone: string;
  countryCode?: string | null;
  otp: string;
  brandName?: string;
  expiryMinutes?: number;
  clientOverride?: { send: (command: SendTextMessageCommand) => Promise<{ MessageId?: string }> };
}

/**
 * Build concise GSM-7 OTP SMS body (<= 160 chars for single-segment delivery).
 */
export function buildOtpSmsBody(input: {
  otp: string;
  brandName?: string;
  expiryMinutes?: number;
}): string {
  const cleanBrand =
    (input.brandName || 'Glimpse')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .slice(0, 20) || 'Glimpse';
  const expiryMinutes = input.expiryMinutes ?? 5;
  return `${cleanBrand}: Your verification code is ${input.otp}. Valid for ${expiryMinutes} minutes. Do not share this code.`;
}

/**
 * Send an OTP verification SMS using AWS End User Messaging SMS (Pinpoint SMS Voice v2).
 */
export async function sendAwsSmsOtp(input: SendSmsOtpInput): Promise<ProviderDeliveryResult> {
  const config = getOtpConfig();

  // Validate configuration before dispatching
  validateOtpDeliveryConfig('sms');

  const {
    destinationPhone,
    countryCode,
    otp,
    brandName = 'Glimpse',
    expiryMinutes = config.otpExpiryMinutes,
    clientOverride,
  } = input;

  // 1. Strictly normalize destination to E.164
  const e164 = normalizeE164(destinationPhone, countryCode);
  const maskedPhone = maskPhone(e164);

  // 2. Build short transactional message (guaranteed <= 160 characters for single-segment GSM-7 delivery)
  const messageBody = buildOtpSmsBody({ otp, brandName, expiryMinutes });

  const client = clientOverride ?? getSmsClient();

  // 3. Sender Identity & Origination Configuration
  const commandInput: SendTextMessageCommandInput = {
    DestinationPhoneNumber: e164,
    MessageBody: messageBody,
    MessageType: 'TRANSACTIONAL',
    ...(config.smsPoolId
      ? { OriginationIdentity: config.smsPoolId }
      : config.smsOriginationIdentity
      ? { OriginationIdentity: config.smsOriginationIdentity }
      : {}),
    ...(config.smsSenderId ? { SenderId: config.smsSenderId } : {}),
    ...(config.sesConfigurationSet ? { ConfigurationSetName: config.sesConfigurationSet } : {}),
  };

  // 4. India DLT (Telecom Regulatory Authority of India) Entity & Template ID Support
  if (e164.startsWith('+91') && config.smsDltEntityId && config.smsDltTemplateId) {
    commandInput.Context = {
      'aws:dlt:entity-id': config.smsDltEntityId,
      'aws:dlt:template-id': config.smsDltTemplateId,
    };
  }

  try {
    const response = await client.send(new SendTextMessageCommand(commandInput));

    return {
      success: true,
      messageId: response.MessageId,
      statusCode: '200',
      providerStatus: 'accepted',
      diagnosticCategory: 'PROVIDER_PENDING',
    };
  } catch (err: unknown) {
    const error = err as { name?: string; message?: string; Code?: string; code?: string };
    const errCode = error.name || error.Code || error.code || 'SMS_DELIVERY_ERROR';
    const rawMessage = error.message || String(err);

    const classified = classifyAwsSmsError({
      errorCode: errCode,
      rawMessage,
      maskedDestination: maskedPhone,
      awsRegion: config.awsRegion,
    });

    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[AWS SMS Dev Hint] ${classified.developerHint}`);
    }

    return {
      success: false,
      diagnosticCategory: classified.category,
      errorCode: classified.errorCode,
      errorMessage: classified.safeUserMessage,
      safeErrorMessage: classified.safeUserMessage,
      isSandboxRestriction: classified.isSandboxRestriction,
    };
  }
}
