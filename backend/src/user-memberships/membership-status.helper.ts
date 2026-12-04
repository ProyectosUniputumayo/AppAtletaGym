import { PlanType } from '../membership-plans/entities/membership-plan.entity.js';
import { PaymentStatus, UserMembershipEntity } from './entities/user-membership.entity.js';
import { daysBetweenDayKeys, getBogotaDayKey } from '../common/date/bogota-day.helper.js';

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
  /** Días que se muestran al atleta (ya descuenta el día de hoy si se escaneó). */
  daysRemaining: number;
  /** Días calendario restantes sin descontar el consumo de hoy. */
  calendarDaysRemaining: number;
  /** true si el día calendario de hoy ya fue consumido con un acceso. */
  dayConsumedToday: boolean;
  sessionsRemaining: number | null;
  reason: string;
}

const EXPIRING_SOON_DAYS = 5;

export function evaluateMembership(
  membership: UserMembershipEntity,
  now: Date = new Date(),
): MembershipEvaluation {
  const todayKey = getBogotaDayKey(now);
  const endDayKey = getBogotaDayKey(new Date(membership.endDate));

  // Días calendario restantes sin contar el consumo de hoy.
  const calendarDaysRemaining = Math.max(0, daysBetweenDayKeys(todayKey, endDayKey));
  const dayConsumedToday = membership.lastAccessDay === todayKey;

  // Si hoy ya se escaneó, el día de hoy se muestra consumido de inmediato.
  const daysRemaining = Math.max(0, calendarDaysRemaining - (dayConsumedToday ? 1 : 0));

  const isSessionPlan = membership.membershipPlan?.planType === PlanType.SESSION;
  // Los planes por sesiones ahora se rigen por días: el contador queda informativo.
  const sessionsRemaining = isSessionPlan ? (membership.sessionsRemaining ?? 0) : null;

  if (membership.paymentStatus === PaymentStatus.PENDING) {
    return {
      effectiveStatus: 'PENDING_PAYMENT',
      isUsableForAccess: false,
      daysRemaining,
      calendarDaysRemaining,
      dayConsumedToday,
      sessionsRemaining,
      reason: 'El pago de la membresía aún está pendiente de confirmación.',
    };
  }

  if (membership.paymentStatus === PaymentStatus.REJECTED) {
    return {
      effectiveStatus: 'REJECTED',
      isUsableForAccess: false,
      daysRemaining,
      calendarDaysRemaining,
      dayConsumedToday,
      sessionsRemaining,
      reason: 'El pago de la membresía fue rechazado o cancelado.',
    };
  }

  // paymentStatus === PaymentStatus.PAID
  // Se permite el acceso mientras quede al menos un día calendario, aunque el
  // día de hoy ya esté consumido (permite reingresar el mismo día).
  if (calendarDaysRemaining <= 0) {
    return {
      effectiveStatus: 'EXPIRED',
      isUsableForAccess: false,
      daysRemaining: 0,
      calendarDaysRemaining: 0,
      dayConsumedToday,
      sessionsRemaining,
      reason: 'La membresía se encuentra vencida por fecha.',
    };
  }

  if (daysRemaining <= EXPIRING_SOON_DAYS) {
    const reason =
      calendarDaysRemaining === 1 && dayConsumedToday
        ? 'Último día de vigencia; el día de hoy ya fue descontado.'
        : `Membresía activa, vence en ${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'}.`;

    return {
      effectiveStatus: 'EXPIRING_SOON',
      isUsableForAccess: true,
      daysRemaining,
      calendarDaysRemaining,
      dayConsumedToday,
      sessionsRemaining,
      reason,
    };
  }

  return {
    effectiveStatus: 'ACTIVE',
    isUsableForAccess: true,
    daysRemaining,
    calendarDaysRemaining,
    dayConsumedToday,
    sessionsRemaining,
    reason: 'Membresía activa y al día.',
  };
}