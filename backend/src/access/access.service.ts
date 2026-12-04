import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PersonEntity } from '../people/entities/person.entity.js';
import { UserMembershipEntity, PaymentStatus } from '../user-memberships/entities/user-membership.entity.js';
import { AccessDecision, AccessLogEntity, AccessMethod } from './entities/access-log.entity.js';
import { evaluateMembership } from '../user-memberships/membership-status.helper.js';
import { PeopleService } from '../people/people.service.js';
import { getBogotaDayKey } from '../common/date/bogota-day.helper.js';

@Injectable()
export class AccessService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(PersonEntity)
    private readonly personRepository: Repository<PersonEntity>,
    @InjectRepository(UserMembershipEntity)
    private readonly membershipRepository: Repository<UserMembershipEntity>,
    @InjectRepository(AccessLogEntity)
    private readonly accessLogRepository: Repository<AccessLogEntity>,
    private readonly peopleService: PeopleService,
  ) {}

  async verifyDocument(rawDocument: string, method: AccessMethod = 'camera') {
    const documentNumber = rawDocument.replace(/\D/g, '').trim();
    if (!documentNumber) {
      throw new BadRequestException('No se detectaron dígitos válidos en el documento o código');
    }

    const person = await this.peopleService.obtenerPersonaPorCodigoODocumento(documentNumber);
    const identifierForLog = person?.documentNumber || documentNumber;

    if (!person) {
      const log = await this.saveLog({
        documentNumber,
        accessGranted: false,
        decision: 'DENIED',
        reason: 'Documento o código de tarjeta no registrado en el sistema.',
        method,
      });
      return {
        accessGranted: false,
        decision: 'DENIED' as AccessDecision,
        reason: log.reason,
        dayDeducted: false,
        alreadyDeductedToday: false,
        sessionDeducted: false,
        documentNumber,
        person: null,
        membership: null,
      };
    }

    const paidMemberships = await this.membershipRepository.find({
      where: {
        person: { id: person.id },
        paymentStatus: PaymentStatus.PAID,
      },
      relations: { membershipPlan: true },
      order: { endDate: 'ASC', createdAt: 'ASC' },
    });

    // Elegimos la membresía usable que vence primero para no desperdiciar días.
    const selectedMembership =
      paidMemberships.find((membership) => evaluateMembership(membership).isUsableForAccess) ??
      paidMemberships[0] ??
      null;

    if (!selectedMembership) {
      const log = await this.saveLog({
        documentNumber: identifierForLog,
        personId: person.id,
        accessGranted: false,
        decision: 'DENIED',
        reason: 'El atleta no tiene una membresía pagada registrada.',
        method,
      });
      return {
        accessGranted: false,
        decision: 'DENIED' as AccessDecision,
        reason: log.reason,
        dayDeducted: false,
        alreadyDeductedToday: false,
        sessionDeducted: false,
        documentNumber: identifierForLog,
        person: {
          id: person.id,
          fullName: `${person.firstName} ${person.firstLastName}`,
          documentNumber: person.documentNumber,
          accessCode: person.accessCode,
          isStudentDiscount: person.isStudentDiscount,
        },
        membership: null,
      };
    }

    const evaluation = evaluateMembership(selectedMembership);

    if (!evaluation.isUsableForAccess) {
      const log = await this.saveLog({
        documentNumber: identifierForLog,
        personId: person.id,
        membershipId: selectedMembership.id,
        accessGranted: false,
        decision: 'DENIED',
        reason: evaluation.reason,
        method,
      });
      return {
        accessGranted: false,
        decision: 'DENIED' as AccessDecision,
        reason: log.reason,
        dayDeducted: false,
        alreadyDeductedToday: evaluation.dayConsumedToday,
        sessionDeducted: false,
        documentNumber: identifierForLog,
        person: {
          id: person.id,
          fullName: `${person.firstName} ${person.firstLastName}`,
          documentNumber: person.documentNumber,
          accessCode: person.accessCode,
          isStudentDiscount: person.isStudentDiscount,
        },
        membership: {
          id: selectedMembership.id,
          planName: selectedMembership.membershipPlan?.name,
          planType: selectedMembership.membershipPlan?.planType,
          endDate: selectedMembership.endDate,
          daysRemaining: evaluation.daysRemaining,
          calendarDaysRemaining: evaluation.calendarDaysRemaining,
          sessionsRemaining: evaluation.sessionsRemaining,
          effectiveStatus: evaluation.effectiveStatus,
        },
      };
    }

    const todayKey = getBogotaDayKey();
    let dayDeducted = false;
    let updatedMembership = selectedMembership;

    await this.dataSource.transaction(async (manager) => {
      const fresh = await manager.findOne(UserMembershipEntity, {
        where: { id: selectedMembership.id },
        loadEagerRelations: false,
        lock: { mode: 'pessimistic_write' },
      });

      if (!fresh) {
        return;
      }

      // El plan no cambia durante la transacción; lo reutilizamos para evaluar.
      fresh.membershipPlan = selectedMembership.membershipPlan;

      const freshEvaluation = evaluateMembership(fresh);
      if (!freshEvaluation.isUsableForAccess) {
        updatedMembership = fresh;
        return;
      }

      if (fresh.lastAccessDay !== todayKey) {
        fresh.lastAccessDay = todayKey;
        await manager.save(fresh);
        dayDeducted = true;
      }

      updatedMembership = fresh;
    });

    const finalEvaluation = evaluateMembership(updatedMembership);
    const daysRemaining = finalEvaluation.daysRemaining;
    const remainingLabel = `${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'}`;
    const deductionNote = dayDeducted
      ? `1 día descontado; quedan ${remainingLabel}.`
      : `El día de hoy ya estaba descontado; quedan ${remainingLabel}.`;
    const reason = `${finalEvaluation.reason} ${deductionNote}`;

    const decision: AccessDecision =
      finalEvaluation.effectiveStatus === 'EXPIRING_SOON' ? 'WARNING_EXPIRING' : 'ALLOWED';

    await this.saveLog({
      documentNumber: identifierForLog,
      personId: person.id,
      membershipId: selectedMembership.id,
      accessGranted: true,
      decision,
      reason,
      method,
    });

    return {
      accessGranted: true,
      decision,
      reason,
      dayDeducted,
      alreadyDeductedToday: finalEvaluation.dayConsumedToday && !dayDeducted,
      sessionDeducted: false,
      documentNumber: identifierForLog,
      person: {
        id: person.id,
        fullName: `${person.firstName} ${person.firstLastName}`,
        documentNumber: person.documentNumber,
        accessCode: person.accessCode,
        isStudentDiscount: person.isStudentDiscount,
      },
      membership: {
        id: selectedMembership.id,
        planName: selectedMembership.membershipPlan?.name,
        planType: selectedMembership.membershipPlan?.planType,
        endDate: selectedMembership.endDate,
        daysRemaining: finalEvaluation.daysRemaining,
        calendarDaysRemaining: finalEvaluation.calendarDaysRemaining,
        sessionsRemaining: finalEvaluation.sessionsRemaining,
        effectiveStatus: finalEvaluation.effectiveStatus,
      },
    };
  }

  async getRecentLogs(limit = 25) {
    return await this.accessLogRepository.find({
      relations: { person: true, membership: { membershipPlan: true } },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  private async saveLog(data: Partial<AccessLogEntity>) {
    const entity = this.accessLogRepository.create(data);
    return await this.accessLogRepository.save(entity);
  }
}