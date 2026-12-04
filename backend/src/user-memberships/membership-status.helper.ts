import { PlanType } from '../membership-plans/entities/membership-plan.entity.js';
import { PaymentStatus, UserMembershipEntity } from './entities/user-membership.entity.js';

export type EffectiveMembershipStatus =
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'EXHAUSTED'
  | 'PENDING_PAYMENT'
  | 'REJECTED';

export interface MembershipEvaluation {
  effectiveStatus: EffectiveMembershipStatus;
  isUsableForAccess: boolean;
  daysRemaining: number;
  sessionsRemaining: number | null;
  reason: string;
}

const EXPIRING_SOON_DAYS = 5;

export function evaluateMembership(
  membership: UserMembershipEntity,
  now: Date = new Date(),
): MembershipEvaluation {
  const endTime = new Date(membership.endDate).getTime();
  const msRemaining = Math.max(0, endTime - now.getTime());
  const daysRemaining = Math.ceil(msRemaining / (1000 * 60 * 60 * 24));
  const isExpiredByDate = endTime <= now.getTime();

  const isSessionPlan = membership.membershipPlan?.planType === PlanType.SESSION;
  const sessionsRemaining = isSessionPlan ? (membership.sessionsRemaining ?? 0) : null;
  const isExhaustedBySessions = isSessionPlan && (sessionsRemaining ?? 0) <= 0;

  if (membership.paymentStatus === PaymentStatus.PENDING) {
    return {
      effectiveStatus: 'PENDING_PAYMENT',
      isUsableForAccess: false,
      daysRemaining,
      sessionsRemaining,
      reason: 'El pago de la membresía aún está pendiente de confirmación.',
    };
  }

  if (membership.paymentStatus === PaymentStatus.REJECTED) {
    return {
      effectiveStatus: 'REJECTED',
      isUsableForAccess: false,
      daysRemaining,
      sessionsRemaining,
      reason: 'El pago de la membresía fue rechazado o cancelado.',
    };
  }

  // paymentStatus === PaymentStatus.PAID
  if (isExpiredByDate) {
    return {
      effectiveStatus: 'EXPIRED',
      isUsableForAccess: false,
      daysRemaining: 0,
      sessionsRemaining,
      reason: 'La membresía se encuentra vencida por fecha.',
    };
  }

  if (isExhaustedBySessions) {
    return {
      effectiveStatus: 'EXHAUSTED',
      isUsableForAccess: false,
      daysRemaining,
      sessionsRemaining: 0,
      reason: 'El bono de sesiones ya fue agotado.',
    };
  }

  if (daysRemaining <= EXPIRING_SOON_DAYS) {
    return {
      effectiveStatus: 'EXPIRING_SOON',
      isUsableForAccess: true,
      daysRemaining,
      sessionsRemaining,
      reason: `Membresía activa, vence en ${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'}.`,
    };
  }

  return {
    effectiveStatus: 'ACTIVE',
    isUsableForAccess: true,
    daysRemaining,
    sessionsRemaining,
    reason: 'Membresía activa y al día.',
  };
}