'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from '@/components/icons';
import styles from './landing.module.scss';

const SECTION_NAV_ITEMS = [
  { id: 'home', label: 'Home' },
] as const;

export function PublicHeader({
  isHomePage = false,
  activePath = '/',
}: {
  isHomePage?: boolean;
  activePath?: '/' | '/contact-us';
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function handleSectionNav(e: React.MouseEvent<HTMLAnchorElement>, sectionId: string) {
    if (!isHomePage) {
      setMobileMenuOpen(false);
      return;
    }
    e.preventDefault();
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <header className={styles.header}>
      <div className={`${styles.container} ${styles.headerInner}`}>
        {isHomePage ? (
          <a
            href="#home"
            onClick={(e) => handleSectionNav(e, 'home')}
            className={styles.brandLink}
            aria-label="Uniglim Home"
          >
            <span className={styles.brandMark} aria-hidden="true">
              U
            </span>
            <span className={styles.brandTextWrap}>
              <span className={styles.brandName}>Uniglim</span>
              <span className={styles.brandBy}>By Creator Tech</span>
            </span>
          </a>
        ) : (
          <Link href="/" className={styles.brandLink} aria-label="Uniglim Home">
            <span className={styles.brandMark} aria-hidden="true">
              U
            </span>
            <span className={styles.brandTextWrap}>
              <span className={styles.brandName}>Uniglim</span>
              <span className={styles.brandBy}>By Creator Tech</span>
            </span>
          </Link>
        )}

        <nav className={styles.navDesktop} aria-label="Primary Navigation">
          {SECTION_NAV_ITEMS.map((item) =>
            isHomePage ? (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => handleSectionNav(e, item.id)}
                className={styles.navLink}
              >
                {item.label}
              </a>
            ) : (
              <Link key={item.id} href={`/#${item.id}`} className={styles.navLink}>
                {item.label}
              </Link>
            )
          )}
          <Link
            href="/contact-us"
            className={`${styles.navLink} ${activePath === '/contact-us' ? styles.navLinkActive : ''}`}
            aria-current={activePath === '/contact-us' ? 'page' : undefined}
          >
            Contact
          </Link>
        </nav>

        <div className={styles.headerActions}>
          <Link
            href="/login"
            className={styles.adminLoginLink}
            title="Organizer and administrator console login"
          >
            <span>Login</span>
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
          {SECTION_NAV_ITEMS.map((item) =>
            isHomePage ? (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => handleSectionNav(e, item.id)}
                className={styles.mobileNavLink}
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.id}
                href={`/#${item.id}`}
                onClick={() => setMobileMenuOpen(false)}
                className={styles.mobileNavLink}
              >
                {item.label}
              </Link>
            )
          )}
          <Link
            href="/contact-us"
            onClick={() => setMobileMenuOpen(false)}
            className={styles.mobileNavLink}
            aria-current={activePath === '/contact-us' ? 'page' : undefined}
          >
            Contact
          </Link>
          <Link
            href="/login"
            className={styles.mobileAdminBtn}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span>Login</span>
            <ArrowRight size={16} />
          </Link>
        </nav>
      )}
    </header>
  );
}

export function PublicFooter() {
  return (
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
          <Link href="/contact-us" className={styles.footerLink}>
            Contact
          </Link>
        </div>
      </div>
    </footer>
  );
}
