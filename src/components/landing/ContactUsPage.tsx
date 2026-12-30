'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
} from '@/components/icons';
import {
  CONTACT_MESSAGE_MAX_LENGTH,
  CONTACT_MESSAGE_MIN_LENGTH,
  CONTACT_SUBJECTS,
  contactSubmissionSchema,
} from '@/lib/validations/contact';
import { PublicFooter, PublicHeader } from './PublicShell';
import styles from './landing.module.scss';

type FormValues = {
  fullName: string;
  email: string;
  subject: string;
  message: string;
};

type FieldErrors = Partial<Record<keyof FormValues, string>>;

const INITIAL_VALUES: FormValues = {
  fullName: '',
  email: '',
  subject: '',
  message: '',
};

export function ContactUsPage() {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitState, setSubmitState] = useState<'idle' | 'success' | 'error'>('idle');
  const [serverError, setServerError] = useState<string | null>(null);

  function updateField<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
    if (submitState !== 'idle') {
      setSubmitState('idle');
      setServerError(null);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const parsed = contactSubmissionSchema.safeParse(values);
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        fullName: flattened.fullName?.[0],
        email: flattened.email?.[0],
        subject: flattened.subject?.[0],
        message: flattened.message?.[0],
      });
      setSubmitState('idle');
      return;
    }

    setFieldErrors({});
    setServerError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        errors?: Partial<Record<keyof FormValues, string[]>>;
      } | null;

      if (!res.ok || !json?.success) {
        if (res.status === 400 && json?.errors) {
          setFieldErrors({
            fullName: json.errors.fullName?.[0],
            email: json.errors.email?.[0],
            subject: json.errors.subject?.[0],
            message: json.errors.message?.[0],
          });
        }
        setServerError(json?.message || null);
        setSubmitState('error');
        return;
      }

      setValues(INITIAL_VALUES);
      setFieldErrors({});
      setSubmitState('success');
    } catch {
      setServerError(null);
      setSubmitState('error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.landingRoot}>
      <PublicHeader activePath="/contact-us" />

      <main>
        <section className={styles.contactHeroSection}>
          <div className={`${styles.container} ${styles.contactHeroInner}`}>
            <div className={styles.eyebrow}>
              <Sparkles size={14} />
              <span>Contact &amp; Support</span>
            </div>
            <h1 className={styles.contactHeroTitle}>We&apos;re Here to Help.</h1>
            <p className={styles.contactHeroDescription}>
              Have a question about Uniglim, need assistance with your account, or want to know
              more about our platform? Send us a message and our team will get back to you.
            </p>
          </div>
        </section>

        <section className={styles.contactMainSection}>
          <div className={`${styles.container} ${styles.contactPageGrid}`}>
            <aside className={styles.contactInfoPanel} aria-label="Contact Information">
              <span className={styles.sectionTagGold}>Creator Tech • Uniglim</span>
              <h2 className={styles.contactInfoTitle}>Let&apos;s Connect</h2>
              <p className={styles.contactInfoDesc}>
                Whether you need assistance with Uniglim, have questions about your account or want
                to share feedback, we&apos;re happy to hear from you.
              </p>

              <div className={styles.contactMetaList}>
                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Product</span>
                  <span className={styles.contactMetaValue}>Uniglim (iOS &amp; Android)</span>
                </div>

                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Company</span>
                  <span className={styles.contactMetaValue}>Creator Tech</span>
                </div>

                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Support</span>
                  <span className={styles.contactMetaValue}>
                    <a
                      href="mailto:info@creatortech.in"
                      className={styles.contactInlineLink}
                    >
                      info@creatortech.in
                    </a>
                  </span>
                </div>

                <div className={styles.contactMetaItem}>
                  <span className={styles.contactMetaLabel}>Policies</span>
                  <div className={styles.contactPolicyLinks}>
                    <Link href="/privacy-policy" className={styles.contactInlineLink}>
                      Privacy Policy
                    </Link>
                    <Link href="/terms-and-conditions" className={styles.contactInlineLink}>
                      Terms &amp; Conditions
                    </Link>
                  </div>
                </div>
              </div>
            </aside>

            <div className={styles.contactFormCard}>
              <h2 className={styles.contactFormTitle}>Send Us a Message</h2>
              <p className={styles.contactFormSubtitle}>
                Fill out the form below and our team will get back to you.
              </p>

              {submitState === 'success' && (
                <div className={`${styles.alertBox} ${styles.alertSuccess}`} role="status">
                  <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <span className={styles.alertTitle}>Thank you for contacting us!</span>
                    <span>
                      Your message has been submitted successfully. Our team will review your
                      enquiry.
                    </span>
                  </div>
                </div>
              )}

              {submitState === 'error' && (
                <div className={`${styles.alertBox} ${styles.alertError}`} role="alert">
                  <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <span>
                      {serverError &&
                      (serverError.includes('wait') || serverError.includes('Too many'))
                        ? serverError
                        : 'Unable to send your message right now. Please try again or contact us directly at '}
                      {!(
                        serverError &&
                        (serverError.includes('wait') || serverError.includes('Too many'))
                      ) && (
                        <>
                          <a
                            href="mailto:info@creatortech.in"
                            className={styles.alertLink}
                          >
                            info@creatortech.in
                          </a>
                          .
                        </>
                      )}
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className={styles.contactForm} noValidate>
                <div className={styles.formField}>
                  <label htmlFor="contact-fullName" className={styles.formLabel}>
                    Full Name<span className={styles.formRequired} aria-hidden="true">*</span>
                  </label>
                  <input
                    id="contact-fullName"
                    name="fullName"
                    type="text"
                    required
                    maxLength={100}
                    autoComplete="name"
                    value={values.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    placeholder="Enter your full name"
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    aria-describedby={fieldErrors.fullName ? 'error-fullName' : undefined}
                    className={`${styles.formControl} ${fieldErrors.fullName ? styles.formControlError : ''}`}
                  />
                  {fieldErrors.fullName && (
                    <span id="error-fullName" className={styles.fieldError}>
                      {fieldErrors.fullName}
                    </span>
                  )}
                </div>

                <div className={styles.formField}>
                  <label htmlFor="contact-email" className={styles.formLabel}>
                    Email Address<span className={styles.formRequired} aria-hidden="true">*</span>
                  </label>
                  <input
                    id="contact-email"
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    value={values.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="you@example.com"
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'error-email' : undefined}
                    className={`${styles.formControl} ${fieldErrors.email ? styles.formControlError : ''}`}
                  />
                  {fieldErrors.email && (
                    <span id="error-email" className={styles.fieldError}>
                      {fieldErrors.email}
                    </span>
                  )}
                </div>

                <div className={styles.formField}>
                  <label htmlFor="contact-subject" className={styles.formLabel}>
                    Subject<span className={styles.formRequired} aria-hidden="true">*</span>
                  </label>
                  <select
                    id="contact-subject"
                    name="subject"
                    required
                    value={values.subject}
                    onChange={(e) => updateField('subject', e.target.value)}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.subject)}
                    aria-describedby={fieldErrors.subject ? 'error-subject' : undefined}
                    className={`${styles.formControl} ${fieldErrors.subject ? styles.formControlError : ''}`}
                  >
                    <option value="">Select a subject</option>
                    {CONTACT_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.subject && (
                    <span id="error-subject" className={styles.fieldError}>
                      {fieldErrors.subject}
                    </span>
                  )}
                </div>

                <div className={styles.formField}>
                  <div className={styles.formLabelRow}>
                    <label htmlFor="contact-message" className={styles.formLabel}>
                      Message<span className={styles.formRequired} aria-hidden="true">*</span>
                    </label>
                    <span className={styles.formCharCount}>
                      {values.message.trim().length} / {CONTACT_MESSAGE_MAX_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="contact-message"
                    name="message"
                    required
                    rows={5}
                    minLength={CONTACT_MESSAGE_MIN_LENGTH}
                    maxLength={CONTACT_MESSAGE_MAX_LENGTH}
                    value={values.message}
                    onChange={(e) => updateField('message', e.target.value)}
                    placeholder="How can we help you?"
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.message)}
                    aria-describedby={fieldErrors.message ? 'error-message' : undefined}
                    className={`${styles.formControl} ${styles.formTextarea} ${fieldErrors.message ? styles.formControlError : ''}`}
                  />
                  {fieldErrors.message && (
                    <span id="error-message" className={styles.fieldError}>
                      {fieldErrors.message}
                    </span>
                  )}
                </div>

                <div>
                  <button type="submit" disabled={submitting} className={styles.submitBtn}>
                    <span>{submitting ? 'Sending Message...' : 'Send Message'}</span>
                    {!submitting && <ArrowRight size={17} />}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
