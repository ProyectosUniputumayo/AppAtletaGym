import { describe, expect, it } from 'vitest';
import { PlanType } from '../membership-plans/entities/membership-plan.entity.js';
import { PaymentStatus, UserMembershipEntity } from './entities/user-membership.entity.js';
import { evaluateMembership } from './membership-status.helper.js';

function makeMembership(overrides: Partial<UserMembershipEntity> = {}): UserMembershipEntity {
  return {
    id: 'membership-1',
    startDate: new Date('2026-12-01T17:00:00.000Z'),
    endDate: new Date('2026-12-31T17:00:00.000Z'),
    lastAccessDay: null,
    sessionsRemaining: 10,
    paymentStatus: PaymentStatus.PAID,
    amountPaid: 100000,
    createdAt: new Date('2026-12-01T17:00:00.000Z'),
    updatedAt: new Date('2026-12-01T17:00:00.000Z'),
    membershipPlan: {
      id: 'plan-1',
      name: 'Básico',
      planType: PlanType.TIME,
    } as UserMembershipEntity['membershipPlan'],
    person: {} as UserMembershipEntity['person'],
    ...overrides,
  };
}

// 2026-12-04 12:00 en Bogotá (UTC-5).
const DEC_4_NOON_BOGOTA = new Date('2026-12-04T17:00:00.000Z');
// 2026-12-05 12:00 en Bogotá (UTC-5).
const DEC_5_NOON_BOGOTA = new Date('2026-12-05T17:00:00.000Z');

describe('evaluateMembership (días por calendario)', () => {
  it('calcula los días restantes sin descontar hoy', () => {
    const result = evaluateMembership(makeMembership(), DEC_4_NOON_BOGOTA);

    expect(result.calendarDaysRemaining).toBe(27);
    expect(result.daysRemaining).toBe(27);
    expect(result.dayConsumedToday).toBe(false);
    expect(result.isUsableForAccess).toBe(true);
  });

  it('descuenta el día de hoy cuando ya se escaneó', () => {
    const result = evaluateMembership(
      makeMembership({ lastAccessDay: '2026-12-04' }),
      DEC_4_NOON_BOGOTA,
    );

    expect(result.calendarDaysRemaining).toBe(27);
    expect(result.daysRemaining).toBe(26);
    expect(result.dayConsumedToday).toBe(true);
    expect(result.isUsableForAccess).toBe(true);
  });

  it('no descuenta un acceso de un día anterior', () => {
    const result = evaluateMembership(
      makeMembership({ lastAccessDay: '2026-12-03' }),
      DEC_4_NOON_BOGOTA,
    );

    expect(result.daysRemaining).toBe(27);
    expect(result.dayConsumedToday).toBe(false);
  });

  it('permite el último día aunque ya se haya descontado', () => {
    const lastDay = makeMembership({
      endDate: new Date('2026-12-05T17:00:00.000Z'),
      lastAccessDay: '2026-12-04',
    });

    const result = evaluateMembership(lastDay, DEC_4_NOON_BOGOTA);

    expect(result.calendarDaysRemaining).toBe(1);
    expect(result.daysRemaining).toBe(0);
    expect(result.isUsableForAccess).toBe(true);
  });

  it('deniega el día siguiente al vencimiento', () => {
    const lastDay = makeMembership({
      endDate: new Date('2026-12-05T17:00:00.000Z'),
    });

    const result = evaluateMembership(lastDay, DEC_5_NOON_BOGOTA);

    expect(result.calendarDaysRemaining).toBe(0);
    expect(result.isUsableForAccess).toBe(false);
    expect(result.effectiveStatus).toBe('EXPIRED');
  });

  it('los planes por sesiones se rigen por días aunque no queden sesiones', () => {
    const sessionPlan = makeMembership({
      sessionsRemaining: 0,
      membershipPlan: {
        id: 'plan-2',
        name: '10 Sesiones',
        planType: PlanType.SESSION,
      } as UserMembershipEntity['membershipPlan'],
    });

    const result = evaluateMembership(sessionPlan, DEC_4_NOON_BOGOTA);

    expect(result.isUsableForAccess).toBe(true);
    expect(result.sessionsRemaining).toBe(0);
  });
});
