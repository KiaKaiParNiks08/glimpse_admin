import type { Metadata } from 'next';
import { ContactUsPage } from '@/components/landing/ContactUsPage';

export const metadata: Metadata = {
  title: 'Contact & Support | Uniglim',
  description:
    'Contact the Uniglim support team for assistance with your account, event access, login and application-related enquiries.',
};

export default function ContactUsRoutePage() {
  return <ContactUsPage />;
}
