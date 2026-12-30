import type { EventBranding } from '../types.ts';

/**
 * Official Glimpse Brand Guidelines palette (matches globals.css / dashboard.module.css):
 * - Primary: #7C3AED (brand violet gradient start) / #6545E8 (primary accent)
 * - Secondary: #6366F1 (brand indigo gradient end) / #17243A (midnight navy surface)
 */
export const BRAND_GUIDELINES = {
  primaryColor: '#7C3AED',
  secondaryColor: '#6366F1',
  accentColor: '#6545E8',
  navyColor: '#17243A',
  appBackground: '#F4F7FC',
  cardSurface: '#FFFFFF',
  textPrimary: '#17243A',
  textSecondary: '#64748B',
  borderColor: '#E2E8F0',
} as const;

const DEFAULT_PUBLIC_ORIGIN = 'https://glimpse-admin-ecru.vercel.app';
export const GLIMPSAPP_LOGO_PATH = '/images/glimpsapp-logo.png';

/**
 * Resolve a public HTTPS URL for the official Glimpsapp mobile app logo so email clients
 * (Gmail, Apple Mail, Outlook) always render it without blocking localhost or data URIs.
 */
export function getGlimpsappLogoUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_BASE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
  ];

  for (const raw of candidates) {
    const trimmed = raw?.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        return `${parsed.origin}${GLIMPSAPP_LOGO_PATH}`;
      }
    } catch {
      // Ignore malformed candidate URL
    }
  }

  return `${DEFAULT_PUBLIC_ORIGIN}${GLIMPSAPP_LOGO_PATH}`;
}

export const DEFAULT_BRANDING: EventBranding = {
  eventName: 'Uniglim',
  eventLogo: getGlimpsappLogoUrl(),
  primaryColor: BRAND_GUIDELINES.primaryColor,
  secondaryColor: BRAND_GUIDELINES.secondaryColor,
  buttonColor: BRAND_GUIDELINES.accentColor,
  backgroundColor: BRAND_GUIDELINES.appBackground,
  footerText: 'Uniglim • Your Event Memory Platform',
};

/**
 * Resolve event branding from the database using event_id or event_code.
 * Falls back to Glimpse brand guidelines when the event has no custom theme.
 */
export async function resolveEventBranding(
  eventId?: string | null,
  eventCode?: string | null
): Promise<EventBranding> {
  if (!eventId && !eventCode) {
    return DEFAULT_BRANDING;
  }

  try {
    const { default: prisma } = await import('../../prisma');
    const event = await prisma.events.findFirst({
      where: {
        ...(eventId ? { id: eventId } : {}),
        ...(eventCode ? { event_code: eventCode } : {}),
      },
      select: {
        title: true,
        cover_image: true,
        app_themes: {
          select: {
            primary_color: true,
            secondary_color: true,
            button_primary_color: true,
            button_secondary_color: true,
          },
        },
      },
    });

    if (!event) {
      return DEFAULT_BRANDING;
    }

    const theme = event.app_themes;
    return {
      eventName: event.title || DEFAULT_BRANDING.eventName,
      eventLogo: getGlimpsappLogoUrl(),
      primaryColor: theme?.primary_color || DEFAULT_BRANDING.primaryColor,
      secondaryColor: theme?.secondary_color || DEFAULT_BRANDING.secondaryColor,
      buttonColor: theme?.button_primary_color || DEFAULT_BRANDING.buttonColor,
      backgroundColor: BRAND_GUIDELINES.appBackground,
      footerText: `Powered by Uniglim • ${event.title}`,
    };
  } catch (error) {
    console.warn('[resolveEventBranding] Error querying event theme, using default:', error);
    return DEFAULT_BRANDING;
  }
}

/**
 * Escape HTML special characters to prevent injection.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface RenderOtpEmailInput {
  otp: string;
  branding: EventBranding;
  expiryMinutes?: number;
}

export interface RenderOtpEmailOutput {
  subject: string;
  html: string;
  text: string;
}

/**
 * Renders a responsive, client-compatible HTML OTP email styled with Glimpse brand
 * guidelines (primary color, secondary color, midnight navy header, and soft light canvas)
 * along with a plain-text fallback.
 */
export function renderOtpEmail(input: RenderOtpEmailInput): RenderOtpEmailOutput {
  const { otp, branding, expiryMinutes = 5 } = input;
  const escapedEventName = escapeHtml(branding.eventName);
  const primaryColor = escapeHtml(branding.primaryColor || BRAND_GUIDELINES.primaryColor);
  const secondaryColor = escapeHtml(branding.secondaryColor || BRAND_GUIDELINES.secondaryColor);
  const bgColor = escapeHtml(branding.backgroundColor || BRAND_GUIDELINES.appBackground);
  const footerText = escapeHtml(branding.footerText);
  const logoUrl = escapeHtml(branding.eventLogo || getGlimpsappLogoUrl());

  const subject = `${branding.eventName}: Your Verification Code is ${otp}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapedEventName} Verification Code</title>
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0; padding: 0; width: 100% !important; background-color: ${bgColor}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; padding: 12px !important; }
      .email-body-pad { padding: 24px 20px !important; }
      .otp-display { font-size: 28px !important; letter-spacing: 6px !important; padding: 16px 12px !important; }
    }
  </style>
</head>
<body style="background-color: ${bgColor}; margin: 0; padding: 28px 0;">
  <center style="width: 100%; background-color: ${bgColor};">
    <div class="email-container" style="max-width: 560px; margin: 0 auto; padding: 16px;">

      <!-- Main Card -->
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: ${BRAND_GUIDELINES.cardSurface}; border-radius: 14px; border: 1px solid ${BRAND_GUIDELINES.borderColor}; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(23, 36, 58, 0.08);">

        <!-- Brand Gradient Accent Strip (Primary -> Secondary) -->
        <tr>
          <td style="height: 6px; background-color: ${primaryColor}; background: linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%); font-size: 0; line-height: 0;">&nbsp;</td>
        </tr>

        <!-- Brand Header -->
        <tr>
          <td style="background-color: ${BRAND_GUIDELINES.navyColor}; padding: 28px 32px; text-align: center;">
            <div style="margin-bottom: 14px;">
              <img src="${logoUrl}" alt="Uniglim Logo" width="68" height="68" style="width: 68px; height: 68px; border-radius: 14px; background-color: #FFFFFF; padding: 4px; object-fit: contain; display: inline-block; border: 1px solid rgba(255, 255, 255, 0.2);" />
            </div>
            <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: #FFFFFF; line-height: 1.3; letter-spacing: -0.01em;">
              ${escapedEventName}
            </h1>
            <p style="margin: 6px 0 0 0; font-size: 13px; font-weight: 500; color: #CBD5E1; letter-spacing: 0.02em;">
              EVENT ACCESS VERIFICATION
            </p>
          </td>
        </tr>

        <!-- Main Body -->
        <tr>
          <td class="email-body-pad" style="padding: 32px 32px 28px 32px; text-align: center;">
            <p style="margin: 0 0 22px 0; font-size: 15px; color: #334155; line-height: 1.6;">
              Enter the single-use verification code below to verify your email and join <strong>${escapedEventName}</strong> on Uniglim.
            </p>

            <!-- OTP Pill -->
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin: 0 auto 22px auto;">
              <tr>
                <td style="background: linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%); background-color: ${primaryColor}; border-radius: 12px; padding: 2px;">
                  <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                    <tr>
                      <td class="otp-display" style="background-color: #EEF2FF; border-radius: 10px; padding: 18px 34px; font-family: 'SF Pro Display', Consolas, Menlo, Monaco, monospace; font-size: 36px; font-weight: 800; color: ${secondaryColor}; letter-spacing: 8px; text-align: center;">
                        ${otp}
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>

            <!-- Expiry Pill -->
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin: 0 auto 24px auto;">
              <tr>
                <td style="background-color: #EEF2FF; border: 1px solid ${primaryColor}; border-radius: 9999px; padding: 6px 14px; font-size: 13px; color: ${BRAND_GUIDELINES.navyColor};">
                  Valid for <strong>${expiryMinutes} minutes</strong>
                </td>
              </tr>
            </table>

            <!-- Security Notice Box -->
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
              <tr>
                <td style="background-color: #F8FAFC; border-left: 4px solid ${primaryColor}; border-radius: 6px; padding: 12px 16px; text-align: left;">
                  <p style="margin: 0; font-size: 12px; color: #475569; line-height: 1.5;">
                    <strong style="color: ${BRAND_GUIDELINES.navyColor};">Security Warning:</strong> Do not share this code with anyone. Uniglim and event organizers will never ask you for this code. If you did not request this login, you can safely ignore this email.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding: 18px 32px; background-color: #F8FAFC; border-top: 1px solid ${BRAND_GUIDELINES.borderColor}; text-align: center;">
            <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; color: ${secondaryColor};">
              ${footerText}
            </p>
            <p style="margin: 0; font-size: 11px; color: #94A3B8;">
              This is an automated security email from Uniglim. Please do not reply directly.
            </p>
          </td>
        </tr>

      </table>

    </div>
  </center>
</body>
</html>`;

  const text = `${branding.eventName} Verification Code

Your single-use verification code is: ${otp}

This code is valid for ${expiryMinutes} minutes.

SECURITY WARNING:
Do not share this code with anyone. Uniglim and event organizers will never ask for this code. If you did not request this verification code, you can safely ignore this message.

${branding.footerText}
(This is an automated security notification.)`;

  return { subject, html, text };
}
