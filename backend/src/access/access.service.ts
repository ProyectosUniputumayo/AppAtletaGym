import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PersonEntity } from '../people/entities/person.entity.js';
import { UserMembershipEntity, PaymentStatus } from '../user-memberships/entities/user-membership.entity.js';
import { PlanType } from '../membership-plans/entities/membership-plan.entity.js';
import { AccessDecision, AccessLogEntity, AccessMethod } from './entities/access-log.entity.js';
import { evaluateMembership } from '../user-memberships/membership-status.helper.js';
import { PeopleService } from '../people/people.service.js';

const SESSION_COOLDOWN_MS = 60_000;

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
        sessionDeducted: false,
        documentNumber,
        person: null,
        membership: null,
      };
    }

    const latestPaid = await this.membershipRepository.findOne({
      where: {
        person: { id: person.id },
        paymentStatus: PaymentStatus.PAID,
      },
      relations: { membershipPlan: true },
      order: { endDate: 'DESC', createdAt: 'DESC' },
    });

    if (!latestPaid) {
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

    const evaluation = evaluateMembership(latestPaid);

    if (!evaluation.isUsableForAccess) {
      const log = await this.saveLog({
        documentNumber: identifierForLog,
        personId: person.id,
        membershipId: latestPaid.id,
        accessGranted: false,
        decision: 'DENIED',
        reason: evaluation.reason,
        method,
      });
      return {
        accessGranted: false,
        decision: 'DENIED' as AccessDecision,
        reason: log.reason,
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
          id: latestPaid.id,
          planName: latestPaid.membershipPlan?.name,
          endDate: latestPaid.endDate,
          daysRemaining: evaluation.daysRemaining,
          sessionsRemaining: evaluation.sessionsRemaining,
          effectiveStatus: evaluation.effectiveStatus,
        },
      };
    }

    let updatedSessions = evaluation.sessionsRemaining;
    let sessionDeducted = false;

    if (latestPaid.membershipPlan?.planType === PlanType.SESSION) {
      const lastAllowedLog = await this.accessLogRepository.findOne({
        where: { personId: person.id, accessGranted: true },
        order: { createdAt: 'DESC' },
      });

      const withinCooldown =
        lastAllowedLog &&
        Date.now() - new Date(lastAllowedLog.createdAt).getTime() < SESSION_COOLDOWN_MS;

      if (!withinCooldown) {
        await this.dataSource.transaction(async (manager) => {
          const fresh = await manager.findOne(UserMembershipEntity, {
            where: { id: latestPaid.id },
            relations: { membershipPlan: true },
          });
          if (fresh && (fresh.sessionsRemaining ?? 0) > 0) {
            fresh.sessionsRemaining = (fresh.sessionsRemaining ?? 0) - 1;
            updatedSessions = fresh.sessionsRemaining;
            sessionDeducted = true;
            await manager.save(fresh);
          }
        });
      }
    }

    const decision: AccessDecision =
      evaluation.effectiveStatus === 'EXPIRING_SOON' ? 'WARNING_EXPIRING' : 'ALLOWED';

    const reason = sessionDeducted
      ? `${evaluation.reason} (1 sesión descontada; quedan ${updatedSessions}).`
      : evaluation.reason;

    await this.saveLog({
      documentNumber: identifierForLog,
      personId: person.id,
      membershipId: latestPaid.id,
      accessGranted: true,
      decision,
      reason,
      method,
    });

    return {
      accessGranted: true,
      decision,
      reason,
      sessionDeducted,
      documentNumber: identifierForLog,
      person: {
        id: person.id,
        fullName: `${person.firstName} ${person.firstLastName}`,
        documentNumber: person.documentNumber,
        accessCode: person.accessCode,
        isStudentDiscount: person.isStudentDiscount,
      },
      membership: {
        id: latestPaid.id,
        planName: latestPaid.membershipPlan?.name,
        endDate: latestPaid.endDate,
        daysRemaining: evaluation.daysRemaining,
        sessionsRemaining: updatedSessions,
        effectiveStatus: evaluation.effectiveStatus,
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