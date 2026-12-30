import { z } from 'zod';

export const CONTACT_SUBJECTS = [
  'General Enquiry',
  'Account & Login Support',
  'Event Related Enquiry',
  'Technical Support',
  'Feedback & Suggestions',
  'Other',
] as const;

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number];

export const CONTACT_MESSAGE_MIN_LENGTH = 10;
export const CONTACT_MESSAGE_MAX_LENGTH = 2000;

export const contactSubmissionSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name must be 100 characters or fewer.')
    .refine((val) => !/[\r\n]/.test(val), 'Full name contains invalid line breaks.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'Email address is too long.')
    .email('Please enter a valid email address.')
    .refine((val) => !/[\r\n]/.test(val), 'Email address contains invalid characters.'),
  subject: z.enum(CONTACT_SUBJECTS, {
    message: 'Please select a valid subject.',
  }),
  message: z
    .string()
    .trim()
    .min(
      CONTACT_MESSAGE_MIN_LENGTH,
      `Message must be at least ${CONTACT_MESSAGE_MIN_LENGTH} characters.`
    )
    .max(
      CONTACT_MESSAGE_MAX_LENGTH,
      `Message must be ${CONTACT_MESSAGE_MAX_LENGTH} characters or fewer.`
    ),
});

export type ContactSubmissionInput = z.infer<typeof contactSubmissionSchema>;
