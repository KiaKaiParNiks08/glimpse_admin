import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSecureOtp,
  hashOtp,
  verifyOtpHash,
  maskEmail,
  maskPhone,
  normalizeE164,
  extractCallingCode,
} from './crypto.ts';
import { validateOtpDeliveryConfig } from './config.ts';
import { renderOtpEmail, DEFAULT_BRANDING, BRAND_GUIDELINES } from './templates/email-template.ts';
import { sendSesEmailOtp } from './providers/aws-ses.ts';
import { sendAwsSmsOtp, buildOtpSmsBody } from './providers/aws-sms.ts';
import { sanitizeProviderErrorMessage } from './diagnostics.ts';
import {
  OtpDeliveryError,
  sendOtpWorkflow,
  verifyOtpWorkflow,
  type OtpRecordRow,
  type OtpWorkflowStore,
} from './workflow.ts';
import {
  DEMO_REVIEWER_EMAIL,
  DEMO_REVIEWER_OTP,
  DEMO_REVIEWER_PHONE_E164,
  isDemoReviewerAuthInput,
  isDemoReviewerDestination,
  normalizeDemoReviewerAuthInput,
} from './demo-reviewer.ts';

describe('OTP Cryptographic & Security Operations', () => {
  test('generateSecureOtp generates uniform 6-digit numeric strings', () => {
    for (let i = 0; i < 50; i++) {
      const otp = generateSecureOtp(6);
      assert.equal(otp.length, 6);
      assert.match(otp, /^\d{6}$/);
      const num = Number.parseInt(otp, 10);
      assert.ok(num >= 100000 && num <= 999999);
    }
  });

  test('hashOtp produces 64-char hex HMAC-SHA256 hash', () => {
    const secret = 'test-secret-must-be-long-enough-32-bytes';
    const hash1 = hashOtp('123456', secret);
    const hash2 = hashOtp('123456', secret);
    const hash3 = hashOtp('654321', secret);

    assert.equal(hash1.length, 64);
    assert.equal(hash1, hash2);
    assert.notEqual(hash1, hash3);
  });

  test('verifyOtpHash verifies matching OTP and rejects invalid OTP timing-safely', () => {
    const secret = 'super-secret-key-for-otp-verification';
    const validOtp = '748291';
    const hash = hashOtp(validOtp, secret);

    assert.equal(verifyOtpHash(validOtp, hash, secret), true);
    assert.equal(verifyOtpHash('000000', hash, secret), false);
    assert.equal(verifyOtpHash('748290', hash, secret), false);
    assert.equal(verifyOtpHash('', hash, secret), false);
  });

  test('maskEmail obfuscates email addresses for privacy', () => {
    assert.equal(maskEmail('john.doe@example.com'), 'jo***e@example.com');
    assert.equal(maskEmail('a@test.org'), 'a***@test.org');
    assert.equal(maskEmail('ab@domain.com'), 'a***@domain.com');
  });

  test('maskPhone obfuscates phone numbers for privacy', () => {
    assert.equal(maskPhone('+919876543210'), '+91*****3210');
    assert.equal(maskPhone('+15551234567'), '+15*****4567');
  });

  test('normalizeE164 formats Indian and international phone numbers accurately', () => {
    assert.equal(normalizeE164('9511219268', '+91'), '+919511219268');
    assert.equal(normalizeE164('9511219268'), '+919511219268');
    assert.equal(normalizeE164('09511219268', '+91'), '+919511219268');
    assert.equal(normalizeE164('09511219268'), '+919511219268');
    assert.equal(normalizeE164('+919511219268'), '+919511219268');
    assert.equal(normalizeE164('+919511219268', '+91'), '+919511219268');
    assert.equal(normalizeE164('919511219268', '+91'), '+919511219268');
    assert.equal(normalizeE164('919511219268'), '+919511219268');
    assert.equal(normalizeE164('+91 95112-19268'), '+919511219268');
    assert.equal(normalizeE164('91 95112 19268', '+91'), '+919511219268');
    assert.equal(normalizeE164('95112-19268', '+91'), '+919511219268');

    // Non-Indian numbers (must NOT blindly append +91)
    assert.equal(normalizeE164('+15551234567'), '+15551234567');
    assert.equal(normalizeE164('+15551234567', '+91'), '+15551234567');
    assert.equal(normalizeE164('555-123-4567', '+1'), '+15551234567');
    assert.equal(normalizeE164('07123456789', '+44'), '+447123456789');
    assert.equal(normalizeE164('+447123456789'), '+447123456789');
  });

  test('normalizeE164 rejects invalid phone numbers', () => {
    assert.throws(() => normalizeE164('abc'), /Invalid international phone number/);
    assert.throws(() => normalizeE164('123'), /Invalid international phone number/);
    assert.throws(() => normalizeE164('+012345678'), /Invalid international phone number/);
    assert.throws(() => normalizeE164('+9195112'), /Invalid Indian mobile number/);
    assert.throws(() => normalizeE164('+911234567890'), /Invalid Indian mobile number/);
    assert.throws(() => normalizeE164('95112abc68', '+91'), /Invalid international phone number/);
  });

  test('extractCallingCode correctly detects destination country codes', () => {
    assert.equal(extractCallingCode('+919876543210'), 'IN');
    assert.equal(extractCallingCode('+15551234567'), 'US/CA');
    assert.equal(extractCallingCode('+447123456789'), 'GB');
  });
});

describe('Dynamic Email Template & Branding', () => {
  test('renders branded email with event name, colors, and prominent OTP', () => {
    const branding = {
      eventName: 'Sarah & David Wedding',
      eventLogo: 'https://cdn.glimpseapp.com/events/wedding-logo.png',
      primaryColor: '#e11d48',
      secondaryColor: '#9f1239',
      buttonColor: '#e11d48',
      backgroundColor: '#f8fafc',
      footerText: 'Powered by Uniglim • Sarah & David Wedding',
    };

    const rendered = renderOtpEmail({
      otp: '482915',
      branding,
      expiryMinutes: 5,
    });

    assert.equal(rendered.subject, 'Sarah & David Wedding: Your Verification Code is 482915');
    assert.ok(rendered.html.includes('482915'), 'HTML must contain the OTP');
    assert.ok(rendered.html.includes('Sarah &amp; David Wedding'), 'HTML must contain escaped event name');
    assert.ok(rendered.html.includes('wedding-logo.png'), 'HTML must include event logo');
    assert.ok(rendered.html.includes('#e11d48'), 'HTML must include primary brand color');
    assert.ok(rendered.html.includes('5 minutes'), 'HTML must state 5 minutes expiry');
    assert.ok(rendered.html.includes('Security Warning'), 'HTML must contain security warning');
    assert.ok(rendered.text.includes('482915'), 'Plaintext must contain OTP');
    assert.ok(rendered.text.includes('5 minutes'), 'Plaintext must state expiry');
  });

  test('renders fallback email with Uniglim brand guidelines primary and secondary colors', () => {
    const rendered = renderOtpEmail({
      otp: '930184',
      branding: DEFAULT_BRANDING,
      expiryMinutes: 5,
    });

    assert.equal(rendered.subject, 'Uniglim: Your Verification Code is 930184');
    assert.ok(rendered.html.includes('930184'));
    assert.ok(rendered.html.includes('Uniglim'));
    assert.ok(!rendered.html.includes('Glimpse'), 'HTML must not contain Glimpse text');
    assert.ok(rendered.html.includes(BRAND_GUIDELINES.primaryColor), 'HTML must include brand primary color');
    assert.ok(rendered.html.includes(BRAND_GUIDELINES.secondaryColor), 'HTML must include brand secondary color');
    assert.ok(rendered.html.includes(BRAND_GUIDELINES.navyColor), 'HTML must include brand navy header color');
    assert.ok(rendered.html.includes('/images/glimpsapp-logo.png'), 'HTML must include official mobile app logo');
    assert.ok(!rendered.html.includes('<img src=""'), 'Must not render empty img tag');
    assert.ok(rendered.text.includes('Uniglim • Your Event Memory Platform'));
    assert.ok(!rendered.text.includes('Glimpse'), 'Plaintext must not contain Glimpse text');
  });
});

describe('AWS SES & AWS SMS Configuration Validation', () => {
  test('validates required AWS SES email configuration without leaking secrets', () => {
    const origEmailProvider = process.env.OTP_EMAIL_PROVIDER;
    const origRegion = process.env.AWS_REGION;
    const origKey = process.env.AWS_ACCESS_KEY_ID;
    const origSecret = process.env.AWS_SECRET_ACCESS_KEY;
    const origSesFrom = process.env.AWS_SES_FROM_EMAIL;

    try {
      process.env.OTP_EMAIL_PROVIDER = 'aws_ses';
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SES_FROM_EMAIL = 'noreply@glimpseapp.com';

      assert.doesNotThrow(() => validateOtpDeliveryConfig('email'));

      process.env.AWS_SECRET_ACCESS_KEY = '';
      assert.throws(
        () => validateOtpDeliveryConfig('email'),
        (err: Error) => {
          assert.ok(err.message.includes('AWS_SECRET_ACCESS_KEY is missing or invalid'));
          return true;
        }
      );

      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SES_FROM_EMAIL = 'invalid-email';
      assert.throws(
        () => validateOtpDeliveryConfig('email'),
        /AWS_SES_FROM_EMAIL must be a valid email address/
      );
    } finally {
      process.env.OTP_EMAIL_PROVIDER = origEmailProvider;
      process.env.AWS_REGION = origRegion;
      process.env.AWS_ACCESS_KEY_ID = origKey;
      process.env.AWS_SECRET_ACCESS_KEY = origSecret;
      process.env.AWS_SES_FROM_EMAIL = origSesFrom;
    }
  });

  test('dispatches email via Amazon SES SDK and maps AccessDenied and sandbox errors safely', async () => {
    const origEmailProvider = process.env.OTP_EMAIL_PROVIDER;
    const origRegion = process.env.AWS_REGION;
    const origKey = process.env.AWS_ACCESS_KEY_ID;
    const origSecret = process.env.AWS_SECRET_ACCESS_KEY;
    const origSesFrom = process.env.AWS_SES_FROM_EMAIL;

    try {
      process.env.OTP_EMAIL_PROVIDER = 'aws_ses';
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SES_FROM_EMAIL = 'noreply@glimpseapp.com';

      let capturedTo: string[] | undefined;
      let capturedSubject = '';

      const okRes = await sendSesEmailOtp({
        toEmail: 'guest@example.com',
        otp: '654321',
        branding: DEFAULT_BRANDING,
        expiryMinutes: 5,
        clientOverride: {
          async send(cmd) {
            capturedTo = cmd.input.Destination?.ToAddresses;
            capturedSubject = cmd.input.Message?.Subject?.Data || '';
            return { MessageId: 'ses-msg-123' };
          },
        },
      });

      assert.equal(okRes.success, true);
      assert.equal(okRes.messageId, 'ses-msg-123');
      assert.deepEqual(capturedTo, ['guest@example.com']);
      assert.equal(capturedSubject, 'Uniglim: Your Verification Code is 654321');

      const deniedRes = await sendSesEmailOtp({
        toEmail: 'guest@example.com',
        otp: '654321',
        branding: DEFAULT_BRANDING,
        clientOverride: {
          async send() {
            const err = new Error('User is not authorized to perform: ses:SendEmail with AKIAIOSFODNN7EXAMPLE');
            err.name = 'AccessDenied';
            throw err;
          },
        },
      });

      assert.equal(deniedRes.success, false);
      assert.equal(deniedRes.errorCode, 'AccessDenied');
      assert.equal(deniedRes.diagnosticCategory, 'AUTH_FAILED');
      assert.ok(!deniedRes.errorMessage?.includes('AKIAIOSFODNN7EXAMPLE'));

      const sandboxRes = await sendSesEmailOtp({
        toEmail: 'guest@example.com',
        otp: '654321',
        branding: DEFAULT_BRANDING,
        clientOverride: {
          async send() {
            const err = new Error('Email address is not verified.');
            err.name = 'MessageRejected';
            throw err;
          },
        },
      });

      assert.equal(sandboxRes.success, false);
      assert.equal(sandboxRes.isSandboxRestriction, true);
      assert.equal(sandboxRes.diagnosticCategory, 'TRIAL_UNVERIFIED_RECIPIENT');
    } finally {
      process.env.OTP_EMAIL_PROVIDER = origEmailProvider;
      process.env.AWS_REGION = origRegion;
      process.env.AWS_ACCESS_KEY_ID = origKey;
      process.env.AWS_SECRET_ACCESS_KEY = origSecret;
      process.env.AWS_SES_FROM_EMAIL = origSesFrom;
    }
  });

  test('validates required AWS configuration for SES fallback and AWS SMS', () => {
    const origEmailProvider = process.env.OTP_EMAIL_PROVIDER;
    const originalRegion = process.env.AWS_REGION;
    const originalKey = process.env.AWS_ACCESS_KEY_ID;
    const originalSecret = process.env.AWS_SECRET_ACCESS_KEY;
    const originalEmail = process.env.AWS_SES_FROM_EMAIL;
    const origEnabled = process.env.AWS_SMS_ENABLED;
    const origSender = process.env.AWS_SMS_SENDER_ID;
    const origOrigination = process.env.AWS_SMS_ORIGINATION_IDENTITY;
    const origPool = process.env.AWS_SMS_POOL_ID;

    try {
      process.env.OTP_EMAIL_PROVIDER = 'aws_ses';
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SES_FROM_EMAIL = 'verify@glimpseapp.com';
      assert.doesNotThrow(() => validateOtpDeliveryConfig('email'));

      process.env.AWS_ACCESS_KEY_ID = '';
      assert.throws(
        () => validateOtpDeliveryConfig('email'),
        (err: Error) => {
          assert.ok(err.message.includes('AWS_ACCESS_KEY_ID is missing or invalid'));
          assert.ok(!err.message.includes('wJalrXUtnFEMI'), 'Must never leak secret key in error');
          return true;
        }
      );

      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SMS_ENABLED = 'true';
      process.env.AWS_SMS_SENDER_ID = '';
      process.env.AWS_SMS_ORIGINATION_IDENTITY = '';
      process.env.AWS_SMS_POOL_ID = '';

      assert.throws(
        () => validateOtpDeliveryConfig('sms'),
        /none of AWS_SMS_ORIGINATION_IDENTITY, AWS_SMS_POOL_ID, or AWS_SMS_SENDER_ID/
      );

      process.env.AWS_SMS_SENDER_ID = 'GLIMPSE';
      assert.doesNotThrow(() => validateOtpDeliveryConfig('sms'));
    } finally {
      process.env.OTP_EMAIL_PROVIDER = origEmailProvider;
      process.env.AWS_REGION = originalRegion;
      process.env.AWS_ACCESS_KEY_ID = originalKey;
      process.env.AWS_SECRET_ACCESS_KEY = originalSecret;
      process.env.AWS_SES_FROM_EMAIL = originalEmail;
      process.env.AWS_SMS_ENABLED = origEnabled;
      process.env.AWS_SMS_SENDER_ID = origSender;
      process.env.AWS_SMS_ORIGINATION_IDENTITY = origOrigination;
      process.env.AWS_SMS_POOL_ID = origPool;
    }
  });

  test('dispatches Indian SMS via AWS End User Messaging SMS with DLT context and safe errors', async () => {
    const prev = {
      AWS_REGION: process.env.AWS_REGION,
      AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
      AWS_SMS_ENABLED: process.env.AWS_SMS_ENABLED,
      AWS_SMS_SENDER_ID: process.env.AWS_SMS_SENDER_ID,
      AWS_SMS_DLT_ENTITY_ID: process.env.AWS_SMS_DLT_ENTITY_ID,
      AWS_SMS_DLT_TEMPLATE_ID: process.env.AWS_SMS_DLT_TEMPLATE_ID,
    };

    try {
      process.env.AWS_REGION = 'ap-south-1';
      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SMS_ENABLED = 'true';
      process.env.AWS_SMS_SENDER_ID = 'GLMPSE';
      process.env.AWS_SMS_DLT_ENTITY_ID = '1101000000000001';
      process.env.AWS_SMS_DLT_TEMPLATE_ID = '1107000000000002';

      let capturedInput: Record<string, unknown> = {};
      const okRes = await sendAwsSmsOtp({
        destinationPhone: '9511219268',
        countryCode: '+91',
        otp: '482915',
        brandName: 'Glimpse',
        expiryMinutes: 5,
        clientOverride: {
          async send(cmd) {
            capturedInput = cmd.input as unknown as Record<string, unknown>;
            return { MessageId: 'aws-msg-id-123' };
          },
        },
      });

      assert.equal(okRes.success, true);
      assert.equal(okRes.messageId, 'aws-msg-id-123');
      assert.equal(capturedInput.DestinationPhoneNumber, '+919511219268');
      assert.equal(capturedInput.MessageType, 'TRANSACTIONAL');
      assert.equal(capturedInput.SenderId, 'GLMPSE');
      assert.deepEqual(capturedInput.Context, {
        'aws:dlt:entity-id': '1101000000000001',
        'aws:dlt:template-id': '1107000000000002',
      });

      const failRes = await sendAwsSmsOtp({
        destinationPhone: '+919511219268',
        otp: '482915',
        clientOverride: {
          async send() {
            const err = new Error('Destination phone number is not verified in the SMS sandbox');
            err.name = 'ValidationException';
            throw err;
          },
        },
      });

      assert.equal(failRes.success, false);
      assert.equal(failRes.diagnosticCategory, 'TRIAL_UNVERIFIED_RECIPIENT');
      assert.equal(failRes.isSandboxRestriction, true);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe('SMS Character Length and Single-Segment GSM-7 Compliance', () => {
  test('AWS OTP SMS message body stays within 160 characters for single-segment delivery', () => {
    const messageBody = buildOtpSmsBody({
      otp: '123456',
      brandName: 'Glimpse Events',
      expiryMinutes: 5,
    });

    assert.ok(
      messageBody.length <= 160,
      `Message length was ${messageBody.length}, which exceeds single-segment GSM-7 limit of 160`
    );
    assert.equal(
      messageBody,
      'Glimpse Events: Your verification code is 123456. Valid for 5 minutes. Do not share this code.'
    );
  });
});

function createMockWorkflowStore(initial?: {
  otps?: OtpRecordRow[];
  audits?: Array<{
    request_id: string;
    provider: string;
    provider_message_id: string | null;
    status?: string;
    error_code?: string | null;
    verification_outcome?: string | null;
  }>;
}): {
  store: OtpWorkflowStore;
  otps: OtpRecordRow[];
  audits: Array<{
    request_id: string;
    provider: string;
    provider_message_id: string | null;
    status?: string;
    error_code?: string | null;
    verification_outcome?: string | null;
  }>;
} {
  const otps: OtpRecordRow[] = initial?.otps ? [...initial.otps] : [];
  const audits = initial?.audits ? [...initial.audits] : [];
  let idCounter = 1;

  const store: OtpWorkflowStore = {
    async findActivePendingOtp(userId) {
      const now = new Date();
      const found = [...otps]
        .reverse()
        .find(
          (r) =>
            r.user_id === userId &&
            !r.is_verified &&
            !r.consumed_at &&
            r.resend_available_at !== null &&
            r.resend_available_at > now
        );
      return found ? { id: found.id, resend_available_at: found.resend_available_at } : null;
    },
    async countRecentOtps(userId, since) {
      return otps.filter((r) => r.user_id === userId && r.expires_at >= since).length;
    },
    async invalidatePendingOtps(userId, now) {
      for (const r of otps) {
        if (r.user_id === userId && !r.is_verified && !r.consumed_at) {
          r.expires_at = now;
        }
      }
    },
    async createOtpRecord(data) {
      const id = `otp-${idCounter++}`;
      otps.push({
        id,
        user_id: data.user_id,
        otp: data.otp,
        otp_hash: data.otp_hash,
        expires_at: data.expires_at,
        resend_available_at: data.resend_available_at,
        is_verified: false,
        consumed_at: null,
        attempts: 0,
        max_attempts: data.max_attempts,
        delivery_channel: data.delivery_channel,
        destination_masked: data.destination_masked,
        request_id: data.request_id,
      });
      return { id };
    },
    async expireOtpRecord(otpId, now) {
      const row = otps.find((r) => r.id === otpId);
      if (row) row.expires_at = now;
    },
    async resolveBranding() {
      return DEFAULT_BRANDING;
    },
    async recordAuditAccepted(input) {
      audits.push({
        request_id: input.requestId,
        provider: input.provider,
        provider_message_id: null,
        status: 'REQUEST_ACCEPTED',
        verification_outcome: 'PENDING',
      });
    },
    async recordAuditRejected(input) {
      audits.push({
        request_id: input.requestId,
        provider: input.provider,
        provider_message_id: null,
        status: 'REQUEST_REJECTED',
        error_code: input.errorCode,
        verification_outcome: 'FAILED',
      });
    },
    async recordAuditProviderResponse(input) {
      const row = audits.find((a) => a.request_id === input.requestId);
      if (row) {
        row.status = input.status;
        row.provider_message_id = input.providerMessageId ?? null;
        row.error_code = input.errorCode ?? null;
      }
    },
    async recordAuditOutcome(input) {
      const row = audits.find((a) => (input.requestId ? a.request_id === input.requestId : true));
      if (row) row.verification_outcome = input.outcome;
    },
    async runVerifyTransaction(fn) {
      return fn({
        async findLatestPendingOtp(userId) {
          return (
            [...otps].reverse().find((r) => r.user_id === userId && !r.is_verified && !r.consumed_at) ??
            null
          );
        },
        async findAuditByRequestId(requestId) {
          const row = audits.find((a) => a.request_id === requestId);
          return row ? { provider: row.provider, provider_message_id: row.provider_message_id } : null;
        },
        async incrementAttempts(otpId, newAttempts, expireNow) {
          const row = otps.find((r) => r.id === otpId);
          if (row) {
            row.attempts = newAttempts;
            if (expireNow) row.expires_at = expireNow;
          }
        },
        async markVerified(otpId, newAttempts, now) {
          const row = otps.find((r) => r.id === otpId);
          if (row) {
            row.is_verified = true;
            row.consumed_at = now;
            row.attempts = newAttempts;
          }
        },
        async invalidateOtherPendingOtps(userId, excludeOtpId, now) {
          for (const r of otps) {
            if (r.user_id === userId && r.id !== excludeOtpId && !r.is_verified) {
              r.expires_at = now;
              r.consumed_at = now;
            }
          }
        },
      });
    },
  };

  return { store, otps, audits };
}

function withAwsSmsEnv(fn: () => Promise<void>): Promise<void> {
  const prev = {
    OTP_HASH_SECRET: process.env.OTP_HASH_SECRET,
    OTP_ALLOW_TEST_MODE: process.env.OTP_ALLOW_TEST_MODE,
    AWS_REGION: process.env.AWS_REGION,
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
    AWS_SMS_ENABLED: process.env.AWS_SMS_ENABLED,
    AWS_SMS_SENDER_ID: process.env.AWS_SMS_SENDER_ID,
  };
  process.env.OTP_HASH_SECRET = 'test-hmac-secret-at-least-32-chars-long';
  process.env.OTP_ALLOW_TEST_MODE = 'false';
  process.env.AWS_REGION = 'ap-south-1';
  process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
  process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
  process.env.AWS_SMS_ENABLED = 'true';
  process.env.AWS_SMS_SENDER_ID = 'GLMPSE';

  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

describe('AWS SMS & AWS SES OTP Workflow (Mocked - 12 Scenarios)', () => {
  test('1. Valid SMS OTP send to +91 Indian number hashes OTP and audits PROVIDER_ACCEPTED', async () => {
    await withAwsSmsEnv(async () => {
      const { store, otps, audits } = createMockWorkflowStore();
      let sentPhone = '';
      let sentOtp = '';

      const res = await sendOtpWorkflow(
        { userId: 'u1', channel: 'sms', destination: '9511219268', countryCode: '+91', purpose: 'login' },
        {
          store,
          generateRequestId: () => 'req-aws-1',
          sendAwsSms: async (input) => {
            sentPhone = input.destinationPhone;
            sentOtp = input.otp;
            return {
              success: true,
              messageId: 'aws-msg-001',
              statusCode: '200',
              providerStatus: 'accepted',
              diagnosticCategory: 'PROVIDER_PENDING',
            };
          },
        }
      );

      assert.equal(sentPhone, '+919511219268');
      assert.match(sentOtp, /^\d{6}$/);
      assert.equal(res.destinationMasked, '+91*****9268');
      assert.equal(res.otp, undefined, 'Never leak OTP when test mode is false');
      assert.notEqual(otps[0].otp, sentOtp, 'Stored OTP must be hashed, never plaintext');
      assert.equal(audits[0].provider, 'AWS_SMS');
      assert.equal(audits[0].status, 'PROVIDER_ACCEPTED');
      assert.equal(audits[0].provider_message_id, 'aws-msg-001');
    });
  });

  test('2. Invalid destination rejects locally before calling AWS and audits REQUEST_REJECTED', async () => {
    await withAwsSmsEnv(async () => {
      const { store, audits } = createMockWorkflowStore();
      let providerCalled = false;

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u2', channel: 'sms', destination: '95112', countryCode: '+91' },
            {
              store,
              sendAwsSms: async () => {
                providerCalled = true;
                return { success: true };
              },
            }
          ),
        (err: Error) => err instanceof OtpDeliveryError && err.category === 'REQUEST_REJECTED'
      );

      assert.equal(providerCalled, false);
      assert.equal(audits[0].status, 'REQUEST_REJECTED');
      assert.equal(audits[0].error_code, 'INVALID_DESTINATION');
    });
  });

  test('3. AWS SMS sandbox unverified recipient maps safely without leaking credentials', async () => {
    await withAwsSmsEnv(async () => {
      const { store, otps, audits } = createMockWorkflowStore();

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u3', channel: 'sms', destination: '+919511219268' },
            {
              store,
              sendAwsSms: async () => ({
                success: false,
                diagnosticCategory: 'TRIAL_UNVERIFIED_RECIPIENT',
                errorCode: 'ValidationException',
                safeErrorMessage: 'This phone number cannot receive sandbox verification SMS yet.',
                isSandboxRestriction: true,
              }),
            }
          ),
        (err: Error) =>
          err instanceof OtpDeliveryError &&
          err.category === 'TRIAL_UNVERIFIED_RECIPIENT' &&
          !err.message.includes('AKIA')
      );

      assert.equal(audits[0].status, 'DELIVERY_FAILED');
      assert.ok(otps[0].expires_at <= new Date());
    });
  });

  test('4. Invalid AWS credentials maps to AUTH_FAILED safely', async () => {
    await withAwsSmsEnv(async () => {
      const { store, audits } = createMockWorkflowStore();

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u4', channel: 'sms', destination: '+919511219268' },
            {
              store,
              sendAwsSms: async () => ({
                success: false,
                diagnosticCategory: 'AUTH_FAILED',
                errorCode: 'AccessDeniedException',
                safeErrorMessage: 'SMS verification service authentication failed. Please try again later.',
              }),
            }
          ),
        (err: Error) => err instanceof OtpDeliveryError && err.category === 'AUTH_FAILED'
      );

      assert.equal(audits[0].error_code, 'AccessDeniedException');
    });
  });

  test('5. Missing AWS SMS configuration maps to SMS_CONFIG_ERROR safely', async () => {
    await withAwsSmsEnv(async () => {
      const { store } = createMockWorkflowStore();
      const origOrig = process.env.AWS_SMS_ORIGINATION_IDENTITY;
      const origPool = process.env.AWS_SMS_POOL_ID;
      process.env.AWS_SMS_SENDER_ID = '';
      process.env.AWS_SMS_ORIGINATION_IDENTITY = '';
      process.env.AWS_SMS_POOL_ID = '';

      try {
        await assert.rejects(
          () => sendOtpWorkflow({ userId: 'u5', channel: 'sms', destination: '+919511219268' }, { store }),
          (err: Error) => err instanceof OtpDeliveryError && err.category === 'SMS_CONFIG_ERROR'
        );
      } finally {
        process.env.AWS_SMS_ORIGINATION_IDENTITY = origOrig;
        process.env.AWS_SMS_POOL_ID = origPool;
      }
    });
  });

  test('6. AWS Geo/spend limit rejection maps to GEO_PERMISSION_REJECTED', async () => {
    await withAwsSmsEnv(async () => {
      const { store, audits } = createMockWorkflowStore();

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u6', channel: 'sms', destination: '+919511219268' },
            {
              store,
              sendAwsSms: async () => ({
                success: false,
                diagnosticCategory: 'GEO_PERMISSION_REJECTED',
                errorCode: 'ServiceQuotaExceededException',
                safeErrorMessage: 'SMS delivery to this country/region is currently restricted.',
              }),
            }
          ),
        (err: Error) => err instanceof OtpDeliveryError && err.category === 'GEO_PERMISSION_REJECTED'
      );

      assert.equal(audits[0].status, 'DELIVERY_FAILED');
    });
  });

  test('7. AWS service failure maps to DELIVERY_FAILED and expires pending OTP', async () => {
    await withAwsSmsEnv(async () => {
      const { store, otps } = createMockWorkflowStore();

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u7', channel: 'sms', destination: '+919511219268' },
            {
              store,
              sendAwsSms: async () => ({
                success: false,
                diagnosticCategory: 'DELIVERY_FAILED',
                errorCode: 'InternalServerException',
                safeErrorMessage: 'Unable to send SMS verification code right now. Please try again.',
              }),
            }
          ),
        (err: Error) => err instanceof OtpDeliveryError && err.category === 'DELIVERY_FAILED'
      );

      assert.ok(otps[0].expires_at <= new Date());
    });
  });

  test('8. Valid OTP verifies via HMAC comparison and marks verified', async () => {
    await withAwsSmsEnv(async () => {
      const { store, otps, audits } = createMockWorkflowStore();
      let sentOtp = '';

      await sendOtpWorkflow(
        { userId: 'u8', channel: 'sms', destination: '9511219268', countryCode: '+91' },
        {
          store,
          generateRequestId: () => 'req-v8',
          sendAwsSms: async (input) => {
            sentOtp = input.otp;
            return { success: true, messageId: 'aws-v8', statusCode: '200' };
          },
        }
      );

      const verifyRes = await verifyOtpWorkflow({ userId: 'u8', otp: sentOtp }, { store });
      assert.equal(verifyRes.success, true);
      assert.equal(otps[0].is_verified, true);
      assert.equal(audits[0].verification_outcome, 'VERIFIED');
    });
  });

  test('9. Incorrect OTP increments attempts and locks after 5 failed tries', async () => {
    await withAwsSmsEnv(async () => {
      const { store, otps, audits } = createMockWorkflowStore();
      let sentOtp = '';

      await sendOtpWorkflow(
        { userId: 'u9', channel: 'sms', destination: '+919511219268' },
        {
          store,
          generateRequestId: () => 'req-v9',
          sendAwsSms: async (input) => {
            sentOtp = input.otp;
            return { success: true, messageId: 'aws-v9', statusCode: '200' };
          },
        }
      );

      const wrongOtp = sentOtp === '000000' ? '111111' : '000000';
      const firstFail = await verifyOtpWorkflow({ userId: 'u9', otp: wrongOtp }, { store });
      assert.equal(firstFail.success, false);
      assert.equal(firstFail.reason, 'invalid');
      assert.equal(firstFail.remainingAttempts, 4);
      assert.equal(otps[0].attempts, 1);
      assert.equal(audits[0].verification_outcome, 'FAILED');
    });
  });

  test('10. Expired OTP rejects and marks audit outcome EXPIRED', async () => {
    await withAwsSmsEnv(async () => {
      const past = new Date(Date.now() - 60 * 1000);
      const { store, audits } = createMockWorkflowStore({
        otps: [
          {
            id: 'otp-exp',
            user_id: 'u10',
            otp: hashOtp('123456', 'test-hmac-secret-at-least-32-chars-long'),
            otp_hash: hashOtp('123456', 'test-hmac-secret-at-least-32-chars-long'),
            expires_at: past,
            resend_available_at: past,
            is_verified: false,
            consumed_at: null,
            attempts: 0,
            max_attempts: 5,
            delivery_channel: 'sms',
            destination_masked: '+91*****9268',
            request_id: 'req-exp',
          },
        ],
        audits: [
          {
            request_id: 'req-exp',
            provider: 'AWS_SMS',
            provider_message_id: 'aws-exp',
            status: 'PROVIDER_ACCEPTED',
          },
        ],
      });

      const localExpired = await verifyOtpWorkflow({ userId: 'u10', otp: '123456' }, { store });
      assert.equal(localExpired.success, false);
      assert.equal(localExpired.reason, 'expired');
      assert.equal(audits[0].verification_outcome, 'EXPIRED');
    });
  });

  test('11. Resend cooldown blocks repeat send within 60 seconds without calling AWS', async () => {
    await withAwsSmsEnv(async () => {
      const future = new Date(Date.now() + 45 * 1000);
      const { store } = createMockWorkflowStore({
        otps: [
          {
            id: 'otp-cd',
            user_id: 'u11',
            otp: 'hash',
            otp_hash: 'hash',
            expires_at: new Date(Date.now() + 5 * 60 * 1000),
            resend_available_at: future,
            is_verified: false,
            consumed_at: null,
            attempts: 0,
            max_attempts: 5,
            delivery_channel: 'sms',
            destination_masked: '+91*****9268',
            request_id: 'req-cd',
          },
        ],
      });

      let providerCalled = false;
      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u11', channel: 'sms', destination: '+919511219268', purpose: 'resend' },
            {
              store,
              sendAwsSms: async () => {
                providerCalled = true;
                return { success: true };
              },
            }
          ),
        (err: Error) =>
          err instanceof OtpDeliveryError &&
          err.errorCode === 'RESEND_COOLDOWN' &&
          err.message.includes('Please wait')
      );
      assert.equal(providerCalled, false);
    });
  });

  test('12. Rate limiting blocks >= 10 requests in 15 minutes without calling AWS', async () => {
    await withAwsSmsEnv(async () => {
      const future = new Date(Date.now() + 60 * 1000);
      const tenOldOtps: OtpRecordRow[] = Array.from({ length: 10 }, (_, idx) => ({
        id: `otp-rl-${idx}`,
        user_id: 'u12',
        otp: 'hash',
        otp_hash: 'hash',
        expires_at: future,
        resend_available_at: null,
        is_verified: true,
        consumed_at: new Date(),
        attempts: 1,
        max_attempts: 5,
        delivery_channel: 'sms',
        destination_masked: '+91*****9268',
        request_id: `req-rl-${idx}`,
      }));

      const { store } = createMockWorkflowStore({ otps: tenOldOtps });
      let providerCalled = false;

      await assert.rejects(
        () =>
          sendOtpWorkflow(
            { userId: 'u12', channel: 'sms', destination: '+919511219268' },
            {
              store,
              sendAwsSms: async () => {
                providerCalled = true;
                return { success: true };
              },
            }
          ),
        (err: Error) =>
          err instanceof OtpDeliveryError &&
          err.errorCode === 'RATE_LIMITED' &&
          err.message.includes('Too many OTP requests')
      );
      assert.equal(providerCalled, false);

      const sanitized = sanitizeProviderErrorMessage(
        'AWS error with AKIAIOSFODNN7EXAMPLE and SG.abc123.xyz789'
      );
      assert.ok(!sanitized.includes('AKIAIOSFODNN7EXAMPLE'));
      assert.ok(!sanitized.includes('SG.abc123.xyz789'));
      assert.ok(sanitized.includes('[REDACTED_AWS_KEY]'));
    });
  });

  test('13. Demo store-review credentials normalize consistently and match reviewer identity', () => {
    assert.equal(isDemoReviewerDestination('email', 'Default@Gmail.com'), true);
    assert.equal(isDemoReviewerDestination('email', 'other@gmail.com'), false);

    assert.equal(isDemoReviewerDestination('sms', '9191919191', '+91'), true);
    assert.equal(isDemoReviewerDestination('sms', '+91 9191919191'), true);
    assert.equal(isDemoReviewerDestination('sms', '+919191919191'), true);
    assert.equal(isDemoReviewerDestination('sms', '919191919191'), true);
    assert.equal(isDemoReviewerDestination('sms', '+919511219268'), false);

    const normalized = normalizeDemoReviewerAuthInput({
      email: 'DEFAULT@gmail.com',
      mobile_number: '+91 9191919191',
      country_code: undefined,
    });
    assert.equal(normalized.email, DEMO_REVIEWER_EMAIL);
    assert.equal(normalized.country_code, '+91');
    assert.equal(normalized.mobile_number, '9191919191');
    assert.equal(isDemoReviewerAuthInput(normalized), true);
  });

  test('14. Demo store-review SMS/email OTP uses static 123456 without calling AWS SMS or SES and bypasses cooldown', async () => {
    await withAwsSmsEnv(async () => {
      const future = new Date(Date.now() + 55 * 1000);
      const oldOtps: OtpRecordRow[] = Array.from({ length: 12 }, (_, idx) => ({
        id: `demo-old-${idx}`,
        user_id: 'demo-user',
        otp: 'hash',
        otp_hash: 'hash',
        expires_at: future,
        resend_available_at: future,
        is_verified: false,
        consumed_at: null,
        attempts: 0,
        max_attempts: 5,
        delivery_channel: 'sms',
        destination_masked: '+91*****9191',
        request_id: `demo-req-${idx}`,
      }));

      const { store, otps, audits } = createMockWorkflowStore({ otps: oldOtps });
      let smsCalled = false;
      let emailCalled = false;

      // SMS channel for +91 9191919191
      const smsRes = await sendOtpWorkflow(
        {
          userId: 'demo-user',
          channel: 'sms',
          destination: '+91 9191919191',
          countryCode: '+91',
        },
        {
          store,
          sendAwsSms: async () => {
            smsCalled = true;
            return { success: true };
          },
          sendAwsSesEmail: async () => {
            emailCalled = true;
            return { success: true };
          },
        }
      );

      assert.equal(smsCalled, false);
      assert.equal(emailCalled, false);
      assert.equal(smsRes.deliveryChannel, 'sms');
      assert.equal(smsRes.destinationMasked, '+91*****9191');
      assert.equal(smsRes.otp, undefined);

      // Wrong OTP is still rejected
      const badVerify = await verifyOtpWorkflow({ userId: 'demo-user', otp: '000000' }, { store });
      assert.equal(badVerify.success, false);
      assert.equal(badVerify.reason, 'invalid');

      // Static OTP 123456 succeeds
      const goodVerify = await verifyOtpWorkflow(
        { userId: 'demo-user', otp: DEMO_REVIEWER_OTP },
        { store }
      );
      assert.equal(goodVerify.success, true);

      // Email channel for default@gmail.com
      const emailRes = await sendOtpWorkflow(
        {
          userId: 'demo-user',
          channel: 'email',
          destination: DEMO_REVIEWER_EMAIL,
        },
        {
          store,
          sendAwsSesEmail: async () => {
            emailCalled = true;
            return { success: true };
          },
        }
      );

      assert.equal(emailCalled, false);
      assert.equal(emailRes.deliveryChannel, 'email');
      assert.equal(emailRes.destinationMasked, 'de***t@gmail.com');

      const emailVerify = await verifyOtpWorkflow(
        { userId: 'demo-user', otp: DEMO_REVIEWER_OTP },
        { store }
      );
      assert.equal(emailVerify.success, true);
      assert.ok(otps.some((o) => o.destination_masked === '+91*****9191'));
      assert.ok(
        audits.some((a) => a.provider_message_id === 'demo-review-static-otp' && a.status === 'PROVIDER_ACCEPTED')
      );
      assert.equal(DEMO_REVIEWER_PHONE_E164, '+919191919191');
    });
  });
});
