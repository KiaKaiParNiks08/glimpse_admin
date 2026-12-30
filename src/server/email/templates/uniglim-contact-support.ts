import { BRAND_GUIDELINES, getGlimpsappLogoUrl } from '../../otp/templates/email-template.ts';

export const CONTACT_SUPPORT_TEMPLATE_NAME = 'uniglim-contact-support';
export const CONTACT_SUPPORT_RECIPIENT = 'info@creatortech.in';
export const CONTACT_WEBSITE_URL = 'https://glimpse-admin-ecru.vercel.app/';

export interface ContactSupportTemplateInput {
  fullName: string;
  email: string;
  subject: string;
  message: string;
  submittedAt: string;
}

export interface RenderedContactSupportEmail {
  templateName: string;
  subject: string;
  html: string;
  text: string;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reusable Uniglim Contact & Support email notification template (`uniglim-contact-support`).
 * All user-supplied values are HTML-escaped prior to interpolation.
 */
export function renderContactSupportEmail(
  input: ContactSupportTemplateInput
): RenderedContactSupportEmail {
  const safeSubject = input.subject.replace(/[\r\n]+/g, ' ').trim();
  const escapedName = escapeEmailHtml(input.fullName);
  const escapedEmail = escapeEmailHtml(input.email);
  const escapedSubject = escapeEmailHtml(safeSubject);
  const escapedSubmittedAt = escapeEmailHtml(input.submittedAt);
  const escapedMessageHtml = escapeEmailHtml(input.message).replace(/\r?\n/g, '<br />');
  const logoUrl = escapeEmailHtml(getGlimpsappLogoUrl());

  const emailSubject = `New Contact Enquiry – Uniglim | ${safeSubject}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapeEmailHtml(emailSubject)}</title>
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0; padding: 0; width: 100% !important; background-color: ${BRAND_GUIDELINES.appBackground}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; padding: 12px !important; }
      .email-body-pad { padding: 24px 20px !important; }
    }
  </style>
</head>
<body style="background-color: ${BRAND_GUIDELINES.appBackground}; margin: 0; padding: 28px 0;">
  <center style="width: 100%; background-color: ${BRAND_GUIDELINES.appBackground};">
    <div class="email-container" style="max-width: 600px; margin: 0 auto; padding: 16px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: ${BRAND_GUIDELINES.cardSurface}; border-radius: 14px; border: 1px solid ${BRAND_GUIDELINES.borderColor}; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(23, 36, 58, 0.08);">
        <tr>
          <td style="height: 6px; background-color: ${BRAND_GUIDELINES.primaryColor}; background: linear-gradient(135deg, ${BRAND_GUIDELINES.primaryColor} 0%, #c026d3 60%, #db2777 100%); font-size: 0; line-height: 0;">&nbsp;</td>
        </tr>

        <tr>
          <td style="background-color: ${BRAND_GUIDELINES.navyColor}; padding: 26px 32px; text-align: center;">
            <div style="margin-bottom: 12px;">
              <img src="${logoUrl}" alt="Uniglim Logo" width="56" height="56" style="width: 56px; height: 56px; border-radius: 12px; background-color: #FFFFFF; padding: 4px; object-fit: contain; display: inline-block; border: 1px solid rgba(255, 255, 255, 0.2);" />
            </div>
            <h1 style="margin: 0; font-size: 21px; font-weight: 700; color: #FFFFFF; line-height: 1.3;">
              New Contact &amp; Support Enquiry
            </h1>
            <p style="margin: 6px 0 0 0; font-size: 13px; color: #CBD5E1;">
              You have received a new message through the Uniglim website.
            </p>
          </td>
        </tr>

        <tr>
          <td class="email-body-pad" style="padding: 28px 32px; text-align: left;">
            <h2 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: ${BRAND_GUIDELINES.primaryColor};">
              Customer details
            </h2>

            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #F8FAFC; border: 1px solid ${BRAND_GUIDELINES.borderColor}; border-radius: 10px; margin-bottom: 22px;">
              <tr>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; width: 130px; font-size: 13px; font-weight: 600; color: ${BRAND_GUIDELINES.textSecondary};">
                  Name
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; font-size: 14px; font-weight: 600; color: ${BRAND_GUIDELINES.textPrimary};">
                  ${escapedName}
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; width: 130px; font-size: 13px; font-weight: 600; color: ${BRAND_GUIDELINES.textSecondary};">
                  Email
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; font-size: 14px; color: ${BRAND_GUIDELINES.primaryColor};">
                  <a href="mailto:${escapedEmail}" style="color: ${BRAND_GUIDELINES.primaryColor}; text-decoration: none; font-weight: 600;">${escapedEmail}</a>
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; width: 130px; font-size: 13px; font-weight: 600; color: ${BRAND_GUIDELINES.textSecondary};">
                  Subject
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid ${BRAND_GUIDELINES.borderColor}; font-size: 14px; font-weight: 600; color: ${BRAND_GUIDELINES.textPrimary};">
                  ${escapedSubject}
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 16px; width: 130px; font-size: 13px; font-weight: 600; color: ${BRAND_GUIDELINES.textSecondary};">
                  Submitted At
                </td>
                <td style="padding: 12px 16px; font-size: 13px; color: ${BRAND_GUIDELINES.textPrimary};">
                  ${escapedSubmittedAt}
                </td>
              </tr>
            </table>

            <h2 style="margin: 0 0 10px 0; font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: ${BRAND_GUIDELINES.primaryColor};">
              Message
            </h2>
            <div style="background-color: #FFFFFF; border: 1px solid ${BRAND_GUIDELINES.borderColor}; border-left: 4px solid ${BRAND_GUIDELINES.primaryColor}; border-radius: 8px; padding: 16px; font-size: 14px; line-height: 1.65; color: #334155; word-break: break-word;">
              ${escapedMessageHtml}
            </div>

            <p style="margin: 20px 0 0 0; font-size: 13px; color: ${BRAND_GUIDELINES.textSecondary};">
              Reply directly to the sender using the supplied email address (<a href="mailto:${escapedEmail}" style="color: ${BRAND_GUIDELINES.primaryColor};">${escapedEmail}</a>).
            </p>
          </td>
        </tr>

        <tr>
          <td style="padding: 18px 32px; background-color: #F8FAFC; border-top: 1px solid ${BRAND_GUIDELINES.borderColor}; text-align: center;">
            <p style="margin: 0 0 4px 0; font-size: 13px; font-weight: 700; color: ${BRAND_GUIDELINES.navyColor};">
              Uniglim
            </p>
            <p style="margin: 0 0 4px 0; font-size: 12px; color: ${BRAND_GUIDELINES.textSecondary};">
              Operated by Creator Tech
            </p>
            <p style="margin: 0; font-size: 12px;">
              <a href="${CONTACT_WEBSITE_URL}" style="color: ${BRAND_GUIDELINES.primaryColor}; text-decoration: none;">${CONTACT_WEBSITE_URL}</a>
            </p>
          </td>
        </tr>
      </table>
    </div>
  </center>
</body>
</html>`;

  const text = `New Contact & Support Enquiry

You have received a new message through the Uniglim website.

Customer details:
Name: ${input.fullName}
Email: ${input.email}
Subject: ${safeSubject}
Submitted At: ${input.submittedAt}

Message:
${input.message}

Reply directly to the sender using the supplied email address: ${input.email}

---
Uniglim
Operated by Creator Tech
${CONTACT_WEBSITE_URL}`;

  return {
    templateName: CONTACT_SUPPORT_TEMPLATE_NAME,
    subject: emailSubject,
    html,
    text,
  };
}
