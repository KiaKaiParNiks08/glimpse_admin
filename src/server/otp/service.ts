import crypto from 'crypto';
import prisma from '../prisma';
import { resolveEventBranding } from './templates/email-template';
import { sendSesEmailOtp } from './providers/aws-ses';
import { sendAwsSmsOtp } from './providers/aws-sms';
import {
  recordAuditRequestAccepted,
  recordAuditRequestRejected,
  recordAuditProviderResponse,
  recordAuditVerificationOutcome,
} from './audit';
import {
  OtpDeliveryError,
  sendOtpWorkflow,
  verifyOtpWorkflow,
  type OtpWorkflowStore,
} from './workflow';
import type {
  SendOtpOptions,
  SendOtpResult,
  VerifyOtpOptions,
  VerifyOtpResult,
} from './types';

export { OtpDeliveryError };

const prismaOtpStore: OtpWorkflowStore = {
  async findActivePendingOtp(userId) {
    return prisma.user_otps.findFirst({
      where: {
        user_id: userId,
        is_verified: false,
        consumed_at: null,
        resend_available_at: { gt: new Date() },
      },
      select: { id: true, resend_available_at: true },
      orderBy: { created_at: 'desc' },
    });
  },

  async countRecentOtps(userId, since) {
    return prisma.user_otps.count({
      where: {
        user_id: userId,
        created_at: { gte: since },
      },
    });
  },

  async invalidatePendingOtps(userId, now) {
    await prisma.user_otps.updateMany({
      where: {
        user_id: userId,
        is_verified: false,
        consumed_at: null,
      },
      data: { expires_at: now },
    });
  },

  async createOtpRecord(data) {
    return prisma.user_otps.create({
      data: {
        ...data,
        is_verified: false,
        attempts: 0,
      },
      select: { id: true },
    });
  },

  async expireOtpRecord(otpId, now) {
    await prisma.user_otps.update({
      where: { id: otpId },
      data: { expires_at: now },
    });
  },

  resolveBranding: resolveEventBranding,
  recordAuditAccepted: recordAuditRequestAccepted,
  recordAuditRejected: recordAuditRequestRejected,
  recordAuditProviderResponse,
  recordAuditOutcome: recordAuditVerificationOutcome,

  async runVerifyTransaction(fn) {
    return prisma.$transaction(async (tx) => {
      return fn({
        async findLatestPendingOtp(userId) {
          return tx.user_otps.findFirst({
            where: {
              user_id: userId,
              is_verified: false,
              consumed_at: null,
            },
            orderBy: { created_at: 'desc' },
          });
        },
        async findAuditByRequestId(requestId) {
          return tx.otp_audit_logs.findFirst({
            where: { request_id: requestId },
            select: { provider: true, provider_message_id: true },
          });
        },
        async incrementAttempts(otpId, newAttempts, expireNow) {
          await tx.user_otps.update({
            where: { id: otpId },
            data: {
              attempts: newAttempts,
              ...(expireNow ? { expires_at: expireNow } : {}),
            },
          });
        },
        async markVerified(otpId, newAttempts, now) {
          await tx.user_otps.update({
            where: { id: otpId },
            data: {
              is_verified: true,
              consumed_at: now,
              attempts: newAttempts,
            },
          });
        },
        async invalidateOtherPendingOtps(userId, excludeOtpId, now) {
          await tx.user_otps.updateMany({
            where: {
              user_id: userId,
              id: { not: excludeOtpId },
              is_verified: false,
            },
            data: {
              expires_at: now,
              consumed_at: now,
            },
          });
        },
      });
    });
  },
};

/**
 * Request, store, and dispatch a secure OTP via AWS End User Messaging SMS or Amazon SES Email.
 */
export async function sendOtpForUser(options: SendOtpOptions): Promise<SendOtpResult> {
  return sendOtpWorkflow(options, {
    store: prismaOtpStore,
    generateRequestId: () => crypto.randomUUID(),
    sendAwsSesEmail: sendSesEmailOtp,
    sendAwsSms: sendAwsSmsOtp,
  });
}

/**
 * Verify an OTP for a user using timing-safe HMAC comparison inside an atomic database transaction.
 */
export async function verifyOtpForUser(options: VerifyOtpOptions): Promise<VerifyOtpResult> {
  return verifyOtpWorkflow(options, {
    store: prismaOtpStore,
  });
}
