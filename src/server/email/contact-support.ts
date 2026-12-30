import crypto from 'crypto';
import { SendEmailCommand, type SendEmailCommandInput } from '@aws-sdk/client-ses';
import { getOtpConfig, validateOtpDeliveryConfig } from '../otp/config.ts';
import { getSesClient } from '../otp/providers/aws-ses.ts';
import { sanitizeProviderErrorMessage } from '../otp/diagnostics.ts';
import {
  CONTACT_SUPPORT_RECIPIENT,
  renderContactSupportEmail,
} from './templates/uniglim-contact-support.ts';
import type { ContactSubmissionInput } from '../../lib/validations/contact.ts';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_REQUESTS = 5;
const DUPLICATE_COOLDOWN_MS = 60 * 1000; // 60 seconds

const ipBuckets = new Map<string, number[]>();
const recentFingerprints = new Map<string, number>();

function pruneExpiredEntries(nowMs: number) {
  if (ipBuckets.size > 500) {
    for (const [key, timestamps] of ipBuckets.entries()) {
      const fresh = timestamps.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) ipBuckets.delete(key);
      else ipBuckets.set(key, fresh);
    }
  }
  if (recentFingerprints.size > 500) {
    for (const [fp, ts] of recentFingerprints.entries()) {
      if (nowMs - ts >= DUPLICATE_COOLDOWN_MS) recentFingerprints.delete(fp);
    }
  }
}

export function buildSubmissionFingerprint(input: ContactSubmissionInput): string {
  const payload = `${input.email.toLowerCase()}|${input.subject}|${input.message.trim()}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function checkContactAbuseGuard(
  clientIp: string,
  input: ContactSubmissionInput,
  nowMs: number = Date.now()
): { allowed: true } | { allowed: false; reason: 'rate_limit' | 'duplicate' } {
  pruneExpiredEntries(nowMs);

  const normalizedIp = clientIp.trim() || 'unknown';
  const existing = (ipBuckets.get(normalizedIp) ?? []).filter(
    (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
  );
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, reason: 'rate_limit' };
  }

  const fingerprint = buildSubmissionFingerprint(input);
  const lastSubmittedAt = recentFingerprints.get(fingerprint);
  if (lastSubmittedAt !== undefined && nowMs - lastSubmittedAt < DUPLICATE_COOLDOWN_MS) {
    return { allowed: false, reason: 'duplicate' };
  }

  return { allowed: true };
}

export function recordContactSubmission(
  clientIp: string,
  input: ContactSubmissionInput,
  nowMs: number = Date.now()
): void {
  const normalizedIp = clientIp.trim() || 'unknown';
  const existing = (ipBuckets.get(normalizedIp) ?? []).filter(
    (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
  );
  existing.push(nowMs);
  ipBuckets.set(normalizedIp, existing);
  recentFingerprints.set(buildSubmissionFingerprint(input), nowMs);
}

export function resetContactAbuseGuardForTests(): void {
  ipBuckets.clear();
  recentFingerprints.clear();
}

export interface SendContactSupportEmailOptions {
  submission: ContactSubmissionInput;
  submittedAt?: string;
  recipientEmail?: string;
  clientOverride?: { send: (command: SendEmailCommand) => Promise<{ MessageId?: string }> };
}

export interface SendContactSupportEmailResult {
  success: boolean;
  messageId?: string;
  templateName: string;
  errorCode?: string;
}

/**
 * Dispatch a Contact & Support enquiry via the existing Amazon SES configuration.
 * Uses the verified AWS SES sender identity as `Source` and the submitter's email as `Reply-To`.
 */
export async function sendContactSupportEmail(
  options: SendContactSupportEmailOptions
): Promise<SendContactSupportEmailResult> {
  const {
    submission,
    submittedAt = new Date().toISOString(),
    recipientEmail = CONTACT_SUPPORT_RECIPIENT,
    clientOverride,
  } = options;

  const config = getOtpConfig();
  validateOtpDeliveryConfig('email');

  const rendered = renderContactSupportEmail({
    fullName: submission.fullName,
    email: submission.email,
    subject: submission.subject,
    message: submission.message,
    submittedAt,
  });

  const client = clientOverride ?? getSesClient();
  const safeFromName = (config.sesFromName || 'Uniglim').replace(/["\r\n]/g, '').trim();
  const sourceHeader = safeFromName
    ? `"${safeFromName}" <${config.sesFromEmail}>`
    : config.sesFromEmail;

  const commandInput: SendEmailCommandInput = {
    Source: sourceHeader,
    Destination: {
      ToAddresses: [recipientEmail],
    },
    ReplyToAddresses: [submission.email],
    Message: {
      Subject: {
        Data: rendered.subject,
        Charset: 'UTF-8',
      },
      Body: {
        Html: {
          Data: rendered.html,
          Charset: 'UTF-8',
        },
        Text: {
          Data: rendered.text,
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
      templateName: rendered.templateName,
    };
  } catch (err: unknown) {
    const error = err as { name?: string; Code?: string; code?: string; message?: string };
    const errCode = error.name || error.Code || error.code || 'SES_DELIVERY_ERROR';
    const safeHint = sanitizeProviderErrorMessage(error.message || String(err));
    console.error(`[Contact Support AWS SES Error] [${errCode}]: ${safeHint}`);
    return {
      success: false,
      templateName: rendered.templateName,
      errorCode: errCode,
    };
  }
}
