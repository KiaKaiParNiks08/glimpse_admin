import type { Metadata } from 'next';
import { LandingPage } from '@/components/landing/LandingPage';

export const metadata: Metadata = {
  title: 'Glimpsapp – Discover Events and Experiences',
  description:
    'Discover events, manage your profile and enjoy connected experiences with Glimpsapp. Secure mobile number verification helps protect your account.',
};

export default function HomePage() {
  return <LandingPage />;
}
