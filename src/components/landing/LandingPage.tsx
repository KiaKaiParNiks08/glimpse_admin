'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  Key,
  Menu,
  QrCode,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  X,
} from '@/components/icons';
import styles from './landing.module.scss';

const NAV_ITEMS = [
  { href: '#home', label: 'Home' },
  { href: '#about', label: 'About' },
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#contact', label: 'Contact' },
] as const;

const FEATURES = [
  {
    title: 'Event Discovery',
    description:
      'Find and join curated events using event invite codes or QR links, with schedules, venues, and live updates in one place.',
    icon: Compass,
  },
  {
    title: 'User Profiles',
    description:
      'Manage your attendee profile, customize event visibility preferences, and connect meaningfully at every gathering.',
    icon: Users,
  },
  {
    title: 'Account Registration',
    description:
      'Start quickly with mobile-first onboarding designed for event guests using your mobile number or supported email.',
    icon: UserCheck,
  },
  {
    title: 'OTP-Based Login',
    description:
      'Sign in cleanly without remembering passwords using one-time verification codes bound to your account.',
    icon: Key,
  },
  {
    title: 'Event Participation',
    description:
      'Explore session timelines, view shared event galleries, save favorite moments, and check venue details effortlessly.',
    icon: Calendar,
  },
  {
    title: 'Application Notifications',
    description:
      'Stay informed with timely alerts for schedule changes, current happenings, activity updates, and organizer announcements.',
    icon: Bell,
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Open the Glimpsapp mobile application',
    description:
      'Launch Glimpsapp on your iOS or Android device and choose the event you are attending.',
  },
  {
    step: '02',
    title: 'Enter your mobile number',
    description:
      'Provide your mobile number on the sign-in screen along with your event invitation details.',
  },
  {
    step: '03',
    title: 'Request the OTP',
    description:
      'Tap continue to request a one-time 6-digit verification code initiated directly by your action.',
  },
  {
    step: '04',
    title: 'Verify your number and access your account',
    description:
      'Enter the verification code before it expires to access your profile, schedule, and event experience.',
  },
] as const;

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function handleSectionNav(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (!href.startsWith('#')) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    const id = href.slice(1);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <div className={styles.landingRoot}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <a
            href="#home"
            onClick={(e) => handleSectionNav(e, '#home')}
            className={styles.brandLink}
            aria-label="Glimpsapp Home"
          >
            <span className={styles.brandMark} aria-hidden="true">
              G
            </span>
            <span className={styles.brandTextWrap}>
              <span className={styles.brandName}>Glimpsapp</span>
              <span className={styles.brandBy}>By Creator Tech</span>
            </span>
          </a>

          <nav className={styles.navDesktop} aria-label="Primary Navigation">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => handleSectionNav(e, item.href)}
                className={styles.navLink}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className={styles.headerActions}>
            <Link
              href="/login"
              className={styles.adminLoginLink}
              title="Organizer and administrator console login"
            >
              <span>Admin Login</span>
              <ArrowRight size={15} />
            </Link>
          </div>

          <button
            type="button"
            className={styles.menuToggle}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {mobileMenuOpen && (
          <nav className={styles.mobileMenu} aria-label="Mobile Navigation">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => handleSectionNav(e, item.href)}
                className={styles.mobileNavLink}
              >
                {item.label}
              </a>
            ))}
            <Link
              href="/login"
              className={styles.mobileAdminBtn}
              onClick={() => setMobileMenuOpen(false)}
            >
              <span>Admin Login (Organizer Console)</span>
              <ArrowRight size={16} />
            </Link>
          </nav>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section id="home" className={styles.heroSection}>
          <div className={`${styles.container} ${styles.heroGrid}`}>
            <div className={styles.heroCopy}>
              <div className={styles.eyebrow}>
                <Sparkles size={14} />
                <span>Creator Tech • Mobile Event Companion</span>
              </div>

              <h1 className={styles.heroTitle}>
                <span className={styles.heroTitleAccent}>
                  Discover Events. Connect. Experience More.
                </span>
              </h1>

              <p className={styles.heroDescription}>
                Glimpsapp brings event attendees, schedules, venue guides, and shared visual
                memories together in one refined mobile experience—protected by fast, user-initiated
                one-time verification.
              </p>

              <div className={styles.heroCtas}>
                <a
                  href="#features"
                  onClick={(e) => handleSectionNav(e, '#features')}
                  className={styles.primaryCta}
                >
                  <span>Explore Features</span>
                  <ArrowRight size={17} />
                </a>
                <a
                  href="#about"
                  onClick={(e) => handleSectionNav(e, '#about')}
                  className={styles.secondaryCta}
                >
                  <span>Discover Glimpsapp</span>
                </a>
              </div>

              <div className={styles.heroHighlights}>
                <div>
                  <span className={styles.highlightLabel}>iOS &amp; Android</span>
                  <span className={styles.highlightSub}>Built for live event guests</span>
                </div>
                <div>
                  <span className={styles.highlightLabel}>OTP Verified</span>
                  <span className={styles.highlightSub}>Passwordless account access</span>
                </div>
                <div>
                  <span className={styles.highlightLabel}>Creator Tech</span>
                  <span className={styles.highlightSub}>Curated event platform</span>
                </div>
              </div>
            </div>

            <div className={styles.heroVisual}>
              <div className={styles.phoneFrame} aria-label="Illustrative Glimpsapp mobile preview">
                <div className={styles.phoneScreen}>
                  <div className={styles.phoneNotchRow}>
                    <span>9:41</span>
                    <span className={styles.phoneNotch} aria-hidden="true" />
                    <span>5G</span>
                  </div>

                  <div className={styles.phoneTopBar}>
                    <span className={styles.phoneAppTitle}>Glimpsapp</span>
                    <span className={styles.phoneStatusChip}>Live Event</span>
                  </div>

                  <div className={styles.phoneHeroCard}>
                    <img
                      src="/mobile-preview/dashboard_hero_sample.jpg"
                      alt="Illustrative event showcase card inside Glimpsapp mobile preview"
                      className={styles.phoneHeroImg}
                    />
                    <div className={styles.phoneHeroOverlay}>
                      <span className={styles.phoneEventTag}>Featured Gathering</span>
                      <div className={styles.phoneEventName}>Evening Showcase &amp; Summit</div>
                      <div className={styles.phoneEventMeta}>
                        Multi-day schedule • Venue map • Photo feed
                      </div>
                    </div>
                  </div>

                  <div className={styles.phoneMiniGrid}>
                    <div className={styles.phoneMiniCard}>
                      <div className={styles.phoneMiniTitle}>Session Schedule</div>
                      <div className={styles.phoneMiniDesc}>Keynote &amp; networking</div>
                    </div>
                    <div className={styles.phoneMiniCard}>
                      <div className={styles.phoneMiniTitle}>Account Security</div>
                      <div className={styles.phoneMiniDesc}>OTP sign-in verified</div>
                    </div>
                  </div>

                  <div className={styles.phoneBottomNav} aria-hidden="true">
                    <span className={styles.phoneBottomNavActive}>Home</span>
                    <span>Schedule</span>
                    <span>Feed</span>
                    <span>Profile</span>
                  </div>
                </div>
              </div>
              <p className={styles.mockupCaption}>
                Illustrative mobile UI mockup showing the Glimpsapp event experience
              </p>
            </div>
          </div>
        </section>

        {/* About Glimpsapp */}
        <section id="about" className={styles.sectionLight}>
          <div className={styles.container}>
            <div className={styles.aboutGrid}>
              <div>
                <span className={styles.sectionTag}>About Glimpsapp</span>
                <h2 className={styles.sectionTitle}>
                  Every event journey, thoughtfully connected on mobile
                </h2>
                <p className={styles.sectionSubtitle}>
                  Developed by Creator Tech, Glimpsapp is a dedicated mobile application for guests
                  and participants to discover events they are invited to, follow session timelines,
                  navigate venues, and engage with event moments—all from a clean, responsive
                  interface.
                </p>

                <div className={styles.aboutPoints}>
                  <div className={styles.aboutPoint}>
                    <span className={styles.aboutPointIcon}>
                      <QrCode size={18} />
                    </span>
                    <div>
                      <strong>Frictionless Event Access</strong>
                      <p className={styles.stepDesc}>
                        Enter an invite code or open a shared event link to step straight into your
                        tailored event hub.
                      </p>
                    </div>
                  </div>

                  <div className={styles.aboutPoint}>
                    <span className={styles.aboutPointIcon}>
                      <Sparkles size={18} />
                    </span>
                    <div>
                      <strong>Rich Participation Experience</strong>
                      <p className={styles.stepDesc}>
                        Explore live schedules, venue contacts, curated session photography, and
                        community highlights throughout the event.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className={styles.aboutCard}>
                <img
                  src="/images/glimpsapp-sidebar-art.svg"
                  alt="Glimpsapp twilight event illustration artwork"
                  className={styles.aboutArtwork}
                />
                <div className={styles.aboutArtworkCaption}>
                  <div style={{ fontSize: '0.75rem', color: '#f3d98b', fontWeight: 700 }}>
                    DESIGNED FOR ATTENDEES &amp; ORGANIZERS
                  </div>
                  <h3 style={{ fontSize: '1.22rem', fontWeight: 700, margin: '0.35rem 0 0.45rem' }}>
                    One companion app across every event milestone
                  </h3>
                  <p style={{ fontSize: '0.92rem', color: '#e2e8f0' }}>
                    From pre-event onboarding and schedule planning to live updates and shared
                    memories, Glimpsapp keeps attendees connected without clutter.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className={styles.sectionNavy}>
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionTagGold}>Platform Capabilities</span>
              <h2 className={styles.sectionTitle}>Built for effortless guest experiences</h2>
              <p className={styles.sectionSubtitleLight}>
                Essential mobile capabilities designed by Creator Tech for reliable event discovery,
                verified access, and real-time participation.
              </p>
            </div>

            <div className={styles.featuresGrid}>
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article key={feature.title} className={styles.featureCard}>
                    <div className={styles.featureIcon}>
                      <Icon size={20} />
                    </div>
                    <h3 className={styles.featureTitle}>{feature.title}</h3>
                    <p className={styles.featureDesc}>{feature.description}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className={styles.sectionSoft}>
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionTag}>How It Works</span>
              <h2 className={styles.sectionTitle}>Simple, verified sign-in in four steps</h2>
              <p className={styles.sectionSubtitle}>
                Getting into your event takes moments—using secure mobile number verification
                requested only when you sign in.
              </p>
            </div>

            <div className={styles.stepsWrapper}>
              <div className={styles.stepsList}>
                {HOW_IT_WORKS_STEPS.map((item) => (
                  <div key={item.step} className={styles.stepCard}>
                    <span className={styles.stepNumber}>{item.step}</span>
                    <div>
                      <h3 className={styles.stepTitle}>{item.title}</h3>
                      <p className={styles.stepDesc}>{item.description}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className={styles.otpPreviewCard} aria-label="Illustrative OTP verification preview">
                <div style={{ fontSize: '0.75rem', color: '#f3d98b', fontWeight: 700 }}>
                  ILLUSTRATIVE VERIFICATION FLOW
                </div>
                <h3 style={{ fontSize: '1.3rem', fontWeight: 700, marginTop: '0.4rem' }}>
                  Enter 6-Digit Verification Code
                </h3>
                <p style={{ fontSize: '0.9rem', color: '#cbd5e1', marginTop: '0.35rem' }}>
                  Sent only after you request verification inside Glimpsapp.
                </p>

                <div className={styles.otpBoxRow} aria-hidden="true">
                  {['•', '•', '•', '•', '•', '•'].map((char, idx) => (
                    <span key={idx} className={styles.otpDigit}>
                      {char}
                    </span>
                  ))}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.8rem',
                    color: '#e2e8f0',
                    borderTop: '1px solid rgba(255,255,255,0.12)',
                    paddingTop: '0.85rem',
                  }}
                >
                  <span>Time-limited single-use code</span>
                  <span style={{ color: '#f3d98b', fontWeight: 600 }}>Never share OTP</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Account Security */}
        <section id="security" className={styles.sectionLight}>
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionTag}>Account Security</span>
              <h2 className={styles.sectionTitle}>Protected verification by design</h2>
              <p className={styles.sectionSubtitle}>
                Mobile verification in Glimpsapp is strictly transparent, user-triggered, and built
                to safeguard attendee accounts.
              </p>
            </div>

            <div className={styles.securityGrid}>
              <article className={styles.securityCard}>
                <span className={styles.securityIcon}>
                  <CheckCircle2 size={20} />
                </span>
                <h3 className={styles.securityTitle}>User-Initiated Verification Only</h3>
                <p className={styles.securityText}>
                  OTPs are sent only after a user explicitly initiates registration, login, or a
                  supported phone number verification action in the app.
                </p>
              </article>

              <article className={styles.securityCard}>
                <span className={styles.securityIcon}>
                  <Clock size={20} />
                </span>
                <h3 className={styles.securityTitle}>Limited Validity Window</h3>
                <p className={styles.securityText}>
                  Every OTP code is valid for a limited time only, becomes invalid once verified or
                  superseded, and enforces cooldown and attempt limits.
                </p>
              </article>

              <article className={styles.securityCard}>
                <span className={styles.securityIcon}>
                  <Shield size={20} />
                </span>
                <h3 className={styles.securityTitle}>Keep Codes Confidential</h3>
                <p className={styles.securityText}>
                  Verification codes are private to your device session and must never be shared with
                  anyone, including other attendees or event organizers.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Contact */}
        <section id="contact" className={styles.sectionSoft}>
          <div className={styles.container}>
            <div className={styles.contactCard}>
              <div>
                <span className={styles.sectionTagGold}>Contact &amp; Support</span>
                <h2 className={styles.sectionTitle} style={{ color: '#ffffff' }}>
                  Creator Tech • Glimpsapp
                </h2>
                <p className={styles.sectionSubtitleLight}>
                  Questions about Glimpsapp, privacy practices, or event access? Reach out through
                  the official support channels provided within the Glimpsapp mobile application or
                  contact your event organizer directly.
                </p>
              </div>

              <div className={styles.contactMetaList}>
                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Product</span>
                  <span className={styles.contactMetaValue}>Glimpsapp (iOS &amp; Android)</span>
                </div>
                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Company</span>
                  <span className={styles.contactMetaValue}>Creator Tech</span>
                </div>
                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Policies &amp; Portal</span>
                  <span className={styles.contactMetaValue}>
                    <Link
                      href="/privacy-policy"
                      style={{ textDecoration: 'underline', marginRight: '1rem' }}
                    >
                      Privacy Policy
                    </Link>
                    <Link
                      href="/terms-and-conditions"
                      style={{ textDecoration: 'underline', marginRight: '1rem' }}
                    >
                      Terms &amp; Conditions
                    </Link>
                    <Link href="/login" style={{ textDecoration: 'underline' }}>
                      Admin Login
                    </Link>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <div style={{ fontSize: '0.88rem' }}>
            Copyright &copy; 2026 Creator Tech. All rights reserved.
          </div>

          <div className={styles.footerLinks}>
            <Link href="/privacy-policy" className={styles.footerLink}>
              Privacy Policy
            </Link>
            <Link href="/terms-and-conditions" className={styles.footerLink}>
              Terms and Conditions
            </Link>
            <a
              href="#contact"
              onClick={(e) => handleSectionNav(e, '#contact')}
              className={styles.footerLink}
            >
              Contact
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
