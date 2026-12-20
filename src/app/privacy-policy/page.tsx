import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy | Glimpsapp',
  description:
    'Privacy Policy describing how Glimpse (iOS & Android) and Glimpsapp Admin collect, process, store, and protect event, media, OTP, and facial-recognition data.',
};

const cardStyle: React.CSSProperties = {
  backgroundColor: '#FFFFFF',
  borderRadius: '14px',
  border: '1px solid #E2E8F0',
  boxShadow: '0 4px 16px rgba(23, 36, 58, 0.06)',
  overflow: 'hidden',
};

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: '1.2rem',
  fontWeight: 700,
  color: '#17243A',
  marginTop: '2rem',
  marginBottom: '0.6rem',
};

const paragraphStyle: React.CSSProperties = {
  color: '#334155',
  margin: '0 0 0.9rem 0',
};

const listStyle: React.CSSProperties = {
  color: '#334155',
  paddingLeft: '1.35rem',
  margin: '0 0 1rem 0',
  display: 'grid',
  gap: '0.45rem',
};

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#F4F7FC',
        padding: '2.5rem 1rem',
        lineHeight: 1.7,
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <article style={cardStyle}>
          <div
            style={{
              height: 6,
              background: 'linear-gradient(135deg, #7C3AED 0%, #6366F1 100%)',
            }}
          />

          <header
            style={{
              backgroundColor: '#17243A',
              color: '#FFFFFF',
              padding: '2rem 2rem 1.75rem',
            }}
          >
            <div
              style={{
                display: 'inline-block',
                fontSize: '0.75rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: '#CBD5E1',
                marginBottom: '0.5rem',
              }}
            >
              Glimpse Mobile App &amp; Glimpsapp Admin
            </div>
            <h1 style={{ margin: 0, fontSize: '2rem', fontWeight: 800 }}>Privacy Policy</h1>
            <p style={{ margin: '0.5rem 0 0', fontSize: '0.92rem', color: '#CBD5E1' }}>
              Last updated: December 20, 2026
            </p>
          </header>

          <div style={{ padding: '2rem' }}>
            <p style={paragraphStyle}>
              This Privacy Policy explains how <strong>Glimpse</strong> (our iOS and Android event
              experience mobile application) and <strong>Glimpsapp Admin</strong> (our web-based
              event management console) collect, use, store, safeguard, and delete personal
              information when guests, event organizers, photographers, and administrators use our
              platform.
            </p>

            <h2 style={sectionHeadingStyle}>1. Information We Collect</h2>
            <ul style={listStyle}>
              <li>
                <strong>Account &amp; Authentication Information:</strong> Depending on how you join
                or administer an event, we collect your mobile number (with country code), email
                address, display name, profile photo, event join code, and—for wedding events—optional
                wedding side (e.g., Bride/Groom side). For corporate events, email domain validation
                and optional LinkedIn profile details may be required by the organizer. For Admin,
                Planner, Photographer, and Support Staff accounts, we store assigned role metadata
                and salted/hashed passwords.
              </li>
              <li>
                <strong>One-Time Password (OTP) &amp; Security Audit Data:</strong> When you request
                an OTP login or update your login email/phone, we generate a time-limited verification
                code. OTP values are stored strictly as cryptographic <strong>HMAC-SHA256 hashes</strong>{' '}
                (never in plaintext). Audit records store masked identifiers (such as{' '}
                <code>jo***e@domain.com</code> or <code>+91*****9268</code>), delivery channel (SMS
                or Email), verification outcome, attempt counts, and provider message IDs.
              </li>
              <li>
                <strong>Event Media &amp; Social Content:</strong> Photos, videos, captions, feed
                posts, likes/favorites, and session gallery media uploaded by you or by event
                photographers/admins for events you have joined.
              </li>
              <li>
                <strong>Optional Biometric Face-Matching Data (Explicit Consent Required):</strong>{' '}
                If you opt into the <em>Find My Photos / People in Media</em> feature, we collect your
                reference selfie, consent status and timestamp, and a mathematical face embedding
                vector used solely to match you to photos inside events you have joined.
              </li>
              <li>
                <strong>Optional Social Profile Links:</strong> Instagram handles and LinkedIn URLs
                you choose to add to your event profile, along with your per-event visibility toggles.
              </li>
              <li>
                <strong>Device &amp; Notification Metadata:</strong> Device installation identifier (
                <code>device_id</code>), platform type (<code>android</code>, <code>ios</code>, or{' '}
                <code>web</code>), and Firebase Cloud Messaging (<code>fcm_token</code>) used to
                deliver push notifications and keep your joined-event session synced.
              </li>
            </ul>

            <h2 style={sectionHeadingStyle}>2. How We Use Information</h2>
            <ul style={listStyle}>
              <li>
                <strong>Authentication &amp; Event Access:</strong> To verify identity via OTP, issue
                event-scoped JWT session tokens, and restrict access so guests only view content for
                events they joined.
              </li>
              <li>
                <strong>Event Delivery &amp; Notifications:</strong> To display schedules, venues,
                contacts, highlights, galleries, e-invites, post-event PDF reports, and push alerts
                (such as new matched photos or event updates).
              </li>
              <li>
                <strong>Automated Safety &amp; Content Moderation:</strong> Feed uploads are screened
                against automated explicit/18+ content checks and organizer moderation workflows. When
                content is moderated, audit logs record the moderation reason and status.
              </li>
              <li>
                <strong>Opt-In Photo Discovery:</strong> When face-matching consent is active, your
                face embedding is compared only against media in your joined events so you can easily
                view photos featuring you.
              </li>
              <li>
                <strong>Platform Maintenance &amp; Reliability:</strong> To enforce rate limits,
                prevent OTP/upload abuse, monitor error diagnostics (with credentials and PII
                masked), and fulfill client subscription quotas.
              </li>
            </ul>

            <h2 style={sectionHeadingStyle}>3. Infrastructure &amp; Third-Party Service Providers</h2>
            <p style={paragraphStyle}>
              We do <strong>not</strong> sell personal data or share guest media with third-party
              advertisers. Information is processed only by trusted infrastructure providers required
              to run Glimpse:
            </p>
            <ul style={listStyle}>
              <li>
                <strong>Amazon Web Services (AWS):</strong> Managed PostgreSQL database hosting,{' '}
                <strong>AWS S3</strong> cloud media storage (with presigned/signed access URLs and
                optional server-side image watermarking), <strong>AWS Rekognition</strong> (for
                opt-in face matching and automated 18+ safety moderation), and{' '}
                <strong>AWS End User Messaging SMS</strong> (for transactional SMS OTP delivery).
              </li>
              <li>
                <strong>Twilio SendGrid:</strong> Transactional email OTP delivery.
              </li>
              <li>
                <strong>Google Firebase (FCM):</strong> Push notification delivery to iOS and Android
                devices.
              </li>
              <li>
                <strong>Vercel:</strong> Application hosting for the Glimpse backend APIs and admin
                web portal.
              </li>
            </ul>

            <h2 style={sectionHeadingStyle}>4. How Glimpsapp Is Maintained &amp; Secured</h2>
            <ul style={listStyle}>
              <li>
                <strong>Tenant &amp; Event Isolation:</strong> Multi-tenant Role-Based Access Control
                (RBAC) separates super-admin, client-admin, event-admin, photographer, and guest
                permissions. Organizers and photographers can access only their assigned events.
              </li>
              <li>
                <strong>Encrypted Credentials &amp; Signed Uploads:</strong> Passwords and OTPs are
                hashed before database storage; media uploads and access rely on HMAC-signed or
                AES-encrypted tokens, TLS encryption in transit, and authenticated API authorization.
              </li>
              <li>
                <strong>Privacy-by-Default Diagnostics:</strong> Server logs mask phone numbers,
                emails, and API keys, and OTP endpoints do not expose verification codes in
                production responses.
              </li>
            </ul>

            <h2 style={sectionHeadingStyle}>5. Your Privacy Controls, Retention &amp; Deletion</h2>
            <ul style={listStyle}>
              <li>
                <strong>Withdraw Face-Recognition Consent Anytime:</strong> You can revoke face
                recognition in the app at any time. Revoking consent immediately clears your biometric
                embedding, deletes your stored reference photo, and removes your face-match links.
              </li>
              <li>
                <strong>Social Visibility Controls:</strong> You can toggle visibility of your
                Instagram and LinkedIn links per event or clear them completely from your profile.
              </li>
              <li>
                <strong>OTP &amp; Session Retention:</strong> Unverified OTPs expire automatically
                (default 5 minutes), are invalidated upon consumption or replacement, and are locked
                after maximum failed attempts.
              </li>
              <li>
                <strong>Account &amp; Media Deletion:</strong> You may request deletion of your
                account, uploaded posts, or event profile data through the in-app account deletion /
                support options or by contacting your event administrator.
              </li>
            </ul>

            <h2 style={sectionHeadingStyle}>6. Children&apos;s Privacy</h2>
            <p style={paragraphStyle}>
              Glimpse is intended for event attendees and organizers. We do not knowingly allow
              children under 13 (or the minimum digital consent age in your jurisdiction) to create
              independent accounts without parent, guardian, or event organizer authorization.
            </p>

            <h2 style={sectionHeadingStyle}>7. Changes to This Policy</h2>
            <p style={paragraphStyle}>
              We may update this Privacy Policy as platform features or legal requirements evolve.
              The &quot;Last updated&quot; date at the top reflects the most recent revision.
            </p>

            <h2 style={sectionHeadingStyle}>8. Contact</h2>
            <p style={{ ...paragraphStyle, marginBottom: 0 }}>
              If you have privacy questions, data-access requests, or account deletion requests,
              please contact the Glimpsapp team or your event organizer through official support
              channels. You can also review our{' '}
              <Link href="/terms-and-conditions" style={{ color: '#6545E8', fontWeight: 600 }}>
                Terms &amp; Conditions
              </Link>
              .
            </p>
          </div>
        </article>
      </div>
    </main>
  );
}
