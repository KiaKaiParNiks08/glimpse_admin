import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTACT_MESSAGE_MAX_LENGTH,
  CONTACT_MESSAGE_MIN_LENGTH,
  CONTACT_SUBJECTS,
  contactSubmissionSchema,
} from '../../lib/validations/contact.ts';
import {
  CONTACT_SUPPORT_RECIPIENT,
  CONTACT_SUPPORT_TEMPLATE_NAME,
  renderContactSupportEmail,
} from './templates/uniglim-contact-support.ts';
import {
  checkContactAbuseGuard,
  recordContactSubmission,
  resetContactAbuseGuardForTests,
  sendContactSupportEmail,
} from './contact-support.ts';

describe('Contact & Support validation schema', () => {
  test('accepts valid submission with any supported subject', () => {
    for (const subject of CONTACT_SUBJECTS) {
      const res = contactSubmissionSchema.safeParse({
        fullName: 'John Doe',
        email: 'John@Example.com',
        subject,
        message: 'I would like to know more about Uniglim.',
      });
      assert.equal(res.success, true);
      if (res.success) {
        assert.equal(res.data.email, 'john@example.com');
      }
    }
  });

  test('rejects invalid email, short/long messages, invalid subjects, and CRLF injection', () => {
    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'A',
        email: 'john@example.com',
        subject: 'General Enquiry',
        message: 'Valid length message text here.',
      }).success,
      false
    );

    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'John Doe',
        email: 'not-an-email',
        subject: 'General Enquiry',
        message: 'Valid length message text here.',
      }).success,
      false
    );

    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'John Doe',
        email: 'john@example.com',
        subject: 'Unsupported Subject',
        message: 'Valid length message text here.',
      }).success,
      false
    );

    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'John Doe',
        email: 'john@example.com',
        subject: 'General Enquiry',
        message: 'x'.repeat(CONTACT_MESSAGE_MIN_LENGTH - 1),
      }).success,
      false
    );

    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'John Doe',
        email: 'john@example.com',
        subject: 'General Enquiry',
        message: 'x'.repeat(CONTACT_MESSAGE_MAX_LENGTH + 1),
      }).success,
      false
    );

    assert.equal(
      contactSubmissionSchema.safeParse({
        fullName: 'John\r\nBcc: evil@example.com',
        email: 'john@example.com',
        subject: 'General Enquiry',
        message: 'Valid length message text here.',
      }).success,
      false
    );
  });
});

describe('Contact & Support email template (uniglim-contact-support)', () => {
  test('renders exact subject, escaped HTML body, and plain-text body', () => {
    const rendered = renderContactSupportEmail({
      fullName: 'Jane <script>alert(1)</script>',
      email: 'jane@example.com',
      subject: 'Account & Login Support',
      message: 'Line 1 <img src=x onerror=alert(1)>\nLine 2 needs help.',
      submittedAt: '2026-12-30T16:30:00.000Z',
    });

    assert.equal(rendered.templateName, CONTACT_SUPPORT_TEMPLATE_NAME);
    assert.equal(rendered.subject, 'New Contact Enquiry – Uniglim | Account & Login Support');

    assert.ok(rendered.html.includes('New Contact &amp; Support Enquiry'));
    assert.ok(rendered.html.includes('Jane &lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!rendered.html.includes('<script>alert(1)</script>'));
    assert.ok(!rendered.html.includes('<img src=x onerror=alert(1)>'));
    assert.ok(rendered.html.includes('Line 1 &lt;img src=x onerror=alert(1)&gt;<br />Line 2 needs help.'));
    assert.ok(rendered.html.includes('jane@example.com'));
    assert.ok(rendered.html.includes('Account &amp; Login Support'));
    assert.ok(rendered.html.includes('2026-12-30T16:30:00.000Z'));
    assert.ok(rendered.html.includes('Operated by Creator Tech'));
    assert.ok(rendered.html.includes('https://glimpse-admin-ecru.vercel.app/'));

    assert.ok(rendered.text.includes('New Contact & Support Enquiry'));
    assert.ok(rendered.text.includes('Name: Jane <script>alert(1)</script>'));
    assert.ok(rendered.text.includes('Email: jane@example.com'));
    assert.ok(rendered.text.includes('Subject: Account & Login Support'));
    assert.ok(rendered.text.includes('Operated by Creator Tech'));
  });
});

describe('AWS SES contact support dispatch & abuse protection', () => {
  test('sends to info@creatortech.in using verified SES Source and submitter Reply-To', async () => {
    const prev = {
      AWS_REGION: process.env.AWS_REGION,
      AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
      AWS_SES_FROM_EMAIL: process.env.AWS_SES_FROM_EMAIL,
      AWS_SES_FROM_NAME: process.env.AWS_SES_FROM_NAME,
    };

    try {
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
      process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      process.env.AWS_SES_FROM_EMAIL = 'noreply@uniglim.com';
      process.env.AWS_SES_FROM_NAME = 'Uniglim Verification';

      let capturedInput: Record<string, unknown> = {};
      const okRes = await sendContactSupportEmail({
        submission: {
          fullName: 'John Doe',
          email: 'john@example.com',
          subject: 'General Enquiry',
          message: 'I would like to know more about Uniglim.',
        },
        submittedAt: '2026-12-30T16:30:00.000Z',
        clientOverride: {
          async send(cmd) {
            capturedInput = cmd.input as unknown as Record<string, unknown>;
            return { MessageId: 'ses-contact-123' };
          },
        },
      });

      assert.equal(okRes.success, true);
      assert.equal(okRes.messageId, 'ses-contact-123');
      assert.equal(okRes.templateName, 'uniglim-contact-support');
      assert.equal(capturedInput.Source, '"Uniglim Verification" <noreply@uniglim.com>');
      assert.deepEqual(capturedInput.Destination, {
        ToAddresses: [CONTACT_SUPPORT_RECIPIENT],
      });
      assert.deepEqual(capturedInput.ReplyToAddresses, ['john@example.com']);
      const messageObj = capturedInput.Message as {
        Subject?: { Data?: string };
        Body?: { Html?: { Data?: string }; Text?: { Data?: string } };
      };
      assert.equal(
        messageObj.Subject?.Data,
        'New Contact Enquiry – Uniglim | General Enquiry'
      );
      assert.ok(messageObj.Body?.Html?.Data?.includes('I would like to know more about Uniglim.'));
      assert.ok(messageObj.Body?.Text?.Data?.includes('Name: John Doe'));

      const failRes = await sendContactSupportEmail({
        submission: {
          fullName: 'John Doe',
          email: 'john@example.com',
          subject: 'Technical Support',
          message: 'Testing AWS SES failure mapping safely.',
        },
        clientOverride: {
          async send() {
            const err = new Error('MessageRejected for AKIAIOSFODNN7EXAMPLE');
            err.name = 'MessageRejected';
            throw err;
          },
        },
      });

      assert.equal(failRes.success, false);
      assert.equal(failRes.errorCode, 'MessageRejected');
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test('enforces duplicate cooldown and per-IP rate limiting', () => {
    resetContactAbuseGuardForTests();
    const baseInput = {
      fullName: 'John Doe',
      email: 'john@example.com',
      subject: 'General Enquiry' as const,
      message: 'First message to support team.',
    };
    const t0 = 1_700_000_000_000;

    assert.deepEqual(checkContactAbuseGuard('203.0.113.10', baseInput, t0), { allowed: true });
    recordContactSubmission('203.0.113.10', baseInput, t0);

    // Exact duplicate within 60s is blocked
    assert.deepEqual(checkContactAbuseGuard('203.0.113.10', baseInput, t0 + 10_000), {
      allowed: false,
      reason: 'duplicate',
    });

    // Different messages allowed up to 5 per 15 min window
    for (let i = 1; i <= 4; i++) {
      const next = { ...baseInput, message: `Different message number ${i} here.` };
      assert.deepEqual(checkContactAbuseGuard('203.0.113.10', next, t0 + i * 1000), {
        allowed: true,
      });
      recordContactSubmission('203.0.113.10', next, t0 + i * 1000);
    }

    // 6th request from same IP within window hits rate limit
    const sixth = { ...baseInput, message: 'Sixth distinct message in window.' };
    assert.deepEqual(checkContactAbuseGuard('203.0.113.10', sixth, t0 + 90_000), {
      allowed: false,
      reason: 'rate_limit',
    });

    // Another IP is still allowed
    assert.deepEqual(checkContactAbuseGuard('203.0.113.11', sixth, t0 + 90_000), {
      allowed: true,
    });
    resetContactAbuseGuardForTests();
  });
});
