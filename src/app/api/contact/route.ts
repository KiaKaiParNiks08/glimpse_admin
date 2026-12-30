import { NextResponse } from 'next/server';
import { contactSubmissionSchema } from '@/lib/validations/contact';
import {
  checkContactAbuseGuard,
  recordContactSubmission,
  sendContactSupportEmail,
} from '@/server/email/contact-support';

function resolveClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * POST /api/contact
 * Public Contact & Support submission endpoint.
 * Validates inputs server-side, enforces rate/duplicate guards, and sends via AWS SES.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: 'Invalid request payload.',
      },
      { status: 400 }
    );
  }

  const parsed = contactSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    const firstError =
      Object.values(fieldErrors).flat()[0] || 'Please check your form entries and try again.';
    return NextResponse.json(
      {
        success: false,
        message: firstError,
        errors: fieldErrors,
      },
      { status: 400 }
    );
  }

  const clientIp = resolveClientIp(request);
  const guard = checkContactAbuseGuard(clientIp, parsed.data);
  if (!guard.allowed) {
    const msg =
      guard.reason === 'duplicate'
        ? 'Your message was already submitted recently. Please wait a moment before sending again.'
        : 'Too many requests. Please wait a few minutes before sending another message.';
    return NextResponse.json(
      {
        success: false,
        message: msg,
      },
      { status: 429 }
    );
  }

  try {
    const result = await sendContactSupportEmail({
      submission: parsed.data,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          message: 'Unable to send your message.',
        },
        { status: 502 }
      );
    }

    recordContactSubmission(clientIp, parsed.data);

    return NextResponse.json(
      {
        success: true,
        message: 'Your message has been submitted successfully.',
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[POST /api/contact] Email dispatch failed:', err instanceof Error ? err.message : 'Unknown error');
    return NextResponse.json(
      {
        success: false,
        message: 'Unable to send your message.',
      },
      { status: 500 }
    );
  }
}
