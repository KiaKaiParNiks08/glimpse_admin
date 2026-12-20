import { getOtpConfig, validateOtpDeliveryConfig } from '../config.ts';
import type { EventBranding, ProviderDeliveryResult } from '../types.ts';
import { renderOtpEmail } from '../templates/email-template.ts';

const SENDGRID_MAIL_SEND_URL = 'https://api.sendgrid.com/v3/mail/send';

export interface SendGridEmailOtpInput {
  toEmail: string;
  otp: string;
  branding: EventBranding;
  expiryMinutes?: number;
  fetchImpl?: typeof fetch;
}

interface SendGridErrorResponse {
  errors?: Array<{
    message?: string;
    field?: string | null;
    help?: string | null;
  }>;
}

/**
 * Send an OTP verification email using SendGrid v3 Mail Send REST API.
 */
export async function sendSendGridEmailOtp(
  input: SendGridEmailOtpInput
): Promise<ProviderDeliveryResult> {
  const config = getOtpConfig();
  validateOtpDeliveryConfig('email');

  const {
    toEmail,
    otp,
    branding,
    expiryMinutes = config.otpExpiryMinutes,
    fetchImpl = fetch,
  } = input;

  const { subject, html, text } = renderOtpEmail({ otp, branding, expiryMinutes });

  const payload = {
    personalizations: [
      {
        to: [{ email: toEmail.trim() }],
      },
    ],
    from: {
      email: config.sendgridFromEmail,
      name: config.sendgridFromName || branding.eventName || 'Glimpse',
    },
    subject,
    content: [
      { type: 'text/plain', value: text },
      { type: 'text/html', value: html },
    ],
    tracking_settings: {
      click_tracking: { enable: false, enable_text: false },
      open_tracking: { enable: false },
    },
  };

  try {
    const response = await fetchImpl(SENDGRID_MAIL_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.sendgridApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      const messageId = response.headers.get('x-message-id') || undefined;
      return {
        success: true,
        messageId,
        statusCode: String(response.status),
      };
    }

    const bodyText = await response.text().catch(() => '');
    let parsedError: SendGridErrorResponse | null = null;
    try {
      parsedError = bodyText ? (JSON.parse(bodyText) as SendGridErrorResponse) : null;
    } catch {
      parsedError = null;
    }

    const providerMsg =
      parsedError?.errors
        ?.map((e) => e.message)
        .filter(Boolean)
        .join('; ') ||
      bodyText ||
      response.statusText ||
      'SendGrid rejected the email request';

    let diagnosticMessage = `SendGrid Email Error (${response.status}): ${providerMsg}`;
    if (response.status === 401 || response.status === 403) {
      diagnosticMessage = `SendGrid Authentication/Sender Error (${response.status}): Check SENDGRID_API_KEY and verify sender identity "${config.sendgridFromEmail}".`;
    }

    console.error(`[SendGrid OTP Error] [${response.status}]:`, diagnosticMessage);

    return {
      success: false,
      statusCode: String(response.status),
      errorCode: `SENDGRID_${response.status}`,
      errorMessage: diagnosticMessage,
    };
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const diagnosticMessage = `SendGrid Email Delivery Failed: ${rawMessage}`;
    console.error('[SendGrid OTP Error]:', diagnosticMessage);

    return {
      success: false,
      errorCode: 'SENDGRID_NETWORK_ERROR',
      errorMessage: diagnosticMessage,
    };
  }
}
