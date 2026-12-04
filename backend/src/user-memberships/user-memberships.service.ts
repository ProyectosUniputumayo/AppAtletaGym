
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { UserMembershipEntity, PaymentStatus } from './entities/user-membership.entity.js';
import { MembershipPlanEntity } from '../membership-plans/entities/membership-plan.entity.js';
import { PersonEntity } from '../people/entities/person.entity.js';
import { UserEntity } from '../users/entities/user.entity.js';
import { UserRoleEntity } from '../roles/entities/user-role.entity.js';
import { CreateUserMembershipDto } from './dtos/create-user-membership.dto.js';
import { PaymentsAuditService } from '../payments-audit/payments-audit.service.js';
import { evaluateMembership } from './membership-status.helper.js';
import { generateUniqueFiveDigitCode } from '../people/helpers/access-code.helper.js';

@Injectable()
export class UserMembershipsService {
  private readonly logger = new Logger(UserMembershipsService.name);

  constructor(
    @InjectRepository(UserMembershipEntity)
    private readonly userMembershipRepository: Repository<UserMembershipEntity>,
    @InjectRepository(MembershipPlanEntity)
    private readonly planRepository: Repository<MembershipPlanEntity>,
    @InjectRepository(PersonEntity)
    private readonly personRepository: Repository<PersonEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    private readonly paymentsAuditService: PaymentsAuditService,
  ) {}

  async createCheckoutOrManual(
    dto: CreateUserMembershipDto,
    authUserId?: string,
    isStaff = false,
  ) {
    const plan = await this.planRepository.findOne({ where: { id: dto.membershipPlanId } });
    if (!plan || !plan.isActive) {
      throw new NotFoundException('El plan de membresía seleccionado no existe o no está activo');
    }

    let person: PersonEntity | null = null;

    if (dto.paymentType === 'manual') {
      if (!isStaff) {
        throw new ForbiddenException('Solo el personal autorizado puede registrar pagos manuales');
      }
      if (!dto.documentNumber) {
        throw new BadRequestException(
          'Para pagos manuales en recepción es obligatorio proporcionar la cédula del cliente',
        );
      }
      person = await this.findOrCreatePersonForClient(dto);
    } else if (authUserId) {
      const user = await this.userRepository.findOne({ where: { id: Number(authUserId) } });
      if (!user) throw new NotFoundException('Usuario autenticado no encontrado');

      person = await this.personRepository.findOne({ where: { user_id: user.id } });
      if (!person) {
        throw new NotFoundException('No se encontró el perfil de persona asociado al usuario logueado');
      }
    } else if (dto.documentNumber) {
      person = await this.findOrCreatePersonForClient(dto);
    } else {
      throw new BadRequestException(
        'Debe iniciar sesión o proporcionar un número de documento (cédula)',
      );
    }

    const activeMembership = await this.userMembershipRepository.findOne({
      where: {
        person: { id: person.id },
        paymentStatus: PaymentStatus.PAID,
      },
      order: { endDate: 'DESC' },
      relations: { membershipPlan: true },
    });

    if (activeMembership) {
      const currentEval = evaluateMembership(activeMembership);
      if (
        currentEval.isUsableForAccess &&
        Number(plan.price) <= Number(activeMembership.membershipPlan?.price ?? 0)
      ) {
        throw new BadRequestException(
          'No puedes comprar un plan inferior o igual al que ya tienes activo',
        );
      }
    }

    const startDate = new Date();
    const endDate = new Date();
    endDate.setDate(startDate.getDate() + plan.durationDays);

    const isManual = dto.paymentType === 'manual';
    const initialStatus = isManual ? PaymentStatus.PAID : PaymentStatus.PENDING;

    const userMembership = this.userMembershipRepository.create({
      person,
      membershipPlan: plan,
      startDate,
      endDate,
      sessionsRemaining: plan.sessions ?? undefined,
      paymentStatus: initialStatus,
      amountPaid: plan.price,
    });

    await this.userMembershipRepository.save(userMembership);

    if (isManual) {
      return {
        message: 'Membresía registrada y pagada exitosamente en recepción por el administrador',
        membershipId: userMembership.id,
        accessCode: person.accessCode,
        paymentStatus: PaymentStatus.PAID,
      };
    }

    const amountInCents = Math.round(parseFloat(String(plan.price)) * 100);
    const currency = 'COP';
    const reference = `ATLETA-GYM-${userMembership.id}`;

    const integritySecret = process.env.WOMPI_INTEGRITY_SECRET;
    if (!integritySecret || !process.env.WOMPI_PUBLIC_KEY) {
      throw new InternalServerErrorException('Wompi no está configurado en el servidor');
    }

    const concatenated = `${reference}${amountInCents}${currency}${integritySecret}`;
    const signature = crypto.createHash('sha256').update(concatenated).digest('hex');

    await this.paymentsAuditService.createTransaction({
      membershipId: userMembership.id,
      reference,
      amountInCents,
      currency,
      status: 'PENDING',
    });

    return {
      message: 'Intención de compra generada exitosamente para Wompi',
      wompiData: {
        publicKey: process.env.WOMPI_PUBLIC_KEY,
        currency,
        amountInCents,
        reference,
        signature,
        redirectUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/payments/success`,
      },
      membershipId: userMembership.id,
    };
  }

  async getMyMembership(authUserId: string) {
    const user = await this.userRepository.findOne({ where: { id: Number(authUserId) } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    const person = await this.personRepository.findOne({ where: { user_id: user.id } });
    if (!person) throw new NotFoundException('Perfil de persona no encontrado');

    const memberships = await this.userMembershipRepository.find({
      where: { person: { id: person.id } },
      relations: { membershipPlan: true },
      order: { createdAt: 'DESC' },
    });

    if (!memberships.length) throw new NotFoundException('No tienes membresías registradas');

    const now = new Date();
    // Preferimos la membresía pagada usable que vence primero (la misma que
    // usaría recepción); si no hay, devolvemos la última registrada.
    const usableMemberships = memberships
      .filter((item) => evaluateMembership(item, now).isUsableForAccess)
      .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());

    const membership = usableMemberships[0] ?? memberships[0];

    return {
      ...membership,
      evaluation: evaluateMembership(membership, now),
    };
  }

  async getMyMembershipHistory(authUserId: string) {
    const user = await this.userRepository.findOne({ where: { id: Number(authUserId) } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    const person = await this.personRepository.findOne({ where: { user_id: user.id } });
    if (!person) throw new NotFoundException('Perfil de persona no encontrado');

    const memberships = await this.userMembershipRepository.find({
      where: { person: { id: person.id } },
      relations: { membershipPlan: true },
      order: { createdAt: 'DESC' },
    });

    const now = new Date();
    return memberships.map((membership) => ({
      ...membership,
      evaluation: evaluateMembership(membership, now),
    }));
  }

  private async findOrCreatePersonForClient(dto: CreateUserMembershipDto): Promise<PersonEntity> {
    const cleanDocument = (dto.documentNumber ?? '').replace(/\D/g, '').trim();
    let person = await this.personRepository.findOne({ where: { documentNumber: cleanDocument } });

    if (!person) {
      if (!dto.firstName || !dto.firstLastName) {
        throw new BadRequestException(
          'La cédula no está registrada en el sistema. Debe proporcionar nombre y apellido.',
        );
      }

      let savedUser: UserEntity | undefined = undefined;

      if (dto.email) {
        const existingEmail = await this.userRepository.findOne({ where: { email: dto.email } });
        if (existingEmail) {
          throw new BadRequestException('El correo electrónico ya está registrado por otro usuario');
        }

        const hashedPassword = await bcrypt.hash(cleanDocument, 10);
        const newUser = this.userRepository.create({
          email: dto.email,
          password_hash: hashedPassword,
          role_id: 3,
        });
        savedUser = await this.userRepository.save(newUser);

        const newUserRole = this.userRoleRepository.create({
          user_id: savedUser.id,
          role_id: 3,
        });
        await this.userRoleRepository.save(newUserRole);
      }

      const accessCode = await generateUniqueFiveDigitCode(this.personRepository);

      person = this.personRepository.create({
        documentNumber: cleanDocument,
        accessCode,
        firstName: dto.firstName,
        firstLastName: dto.firstLastName,
        cellphone: dto.cellphone,
        isStudentDiscount: dto.isStudentDiscount ?? false,
        user_id: savedUser ? savedUser.id : undefined,
      });
      person = await this.personRepository.save(person);
    } else if (dto.email && !person.user_id) {
      const existingEmail = await this.userRepository.findOne({ where: { email: dto.email } });
      if (existingEmail) {
        throw new BadRequestException('El correo electrónico ya está registrado por otro usuario');
      }

      const hashedPassword = await bcrypt.hash(cleanDocument, 10);
      const newUser = this.userRepository.create({
        email: dto.email,
        password_hash: hashedPassword,
        role_id: 3,
      });
      const savedUser = await this.userRepository.save(newUser);

      const newUserRole = this.userRoleRepository.create({
        user_id: savedUser.id,
        role_id: 3,
      });
      await this.userRoleRepository.save(newUserRole);

      person.user_id = savedUser.id;
      if (dto.cellphone) person.cellphone = dto.cellphone;
      if (typeof dto.isStudentDiscount === 'boolean') {
        person.isStudentDiscount = dto.isStudentDiscount;
      }
      if (!person.accessCode) {
        person.accessCode = await generateUniqueFiveDigitCode(this.personRepository);
      }
      person = await this.personRepository.save(person);
    }

    return person;
  }

  async handleWompiWebhook(eventData: any) {
    if (eventData?.event !== 'transaction.updated') return { received: true };

    const transaction = eventData.data?.transaction;
    const reference: string | undefined = transaction?.reference;
    const status: string | undefined = transaction?.status;
    if (!reference?.startsWith('ATLETA-GYM-') || !status) return { received: true };

    const membershipId = reference.replace('ATLETA-GYM-', '');
    const userMembership = await this.userMembershipRepository.findOne({
      where: { id: membershipId },
      relations: { membershipPlan: true },
    });
    if (!userMembership) return { received: true };

    if (userMembership.paymentStatus === PaymentStatus.PAID) return { received: true };

    if (status === 'APPROVED') {
      const expectedCents = Math.round(parseFloat(String(userMembership.amountPaid)) * 100);
      if (transaction.amount_in_cents !== expectedCents || transaction.currency !== 'COP') {
        this.logger.error(
          `Monto/moneda no coinciden para ${reference}: ${transaction.amount_in_cents} ${transaction.currency}`,
        );
        return { received: true };
      }

      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(startDate.getDate() + (userMembership.membershipPlan?.durationDays ?? 0));
      userMembership.startDate = startDate;
      userMembership.endDate = endDate;
      userMembership.paymentStatus = PaymentStatus.PAID;
      await this.userMembershipRepository.save(userMembership);
    } else if (status === 'DECLINED' || status === 'ERROR' || status === 'VOIDED') {
      userMembership.paymentStatus = PaymentStatus.REJECTED;
      await this.userMembershipRepository.save(userMembership);
    }

    await this.paymentsAuditService.updateTransactionStatusByReference(reference, status, eventData);
    return { received: true };
  }

  verifyWompiEventSignature(eventData: any): boolean {
    const secret = process.env.WOMPI_EVENTS_SECRET;
    if (!secret) {
      this.logger.error('WOMPI_EVENTS_SECRET no configurado; se rechaza el evento');
      return false;
    }
    const properties: string[] | undefined = eventData?.signature?.properties;
    const checksum: string | undefined = eventData?.signature?.checksum;
    if (!Array.isArray(properties) || !checksum || eventData?.timestamp === undefined) return false;

    let concatenated = '';
    for (const prop of properties) {
      const value = prop.split('.').reduce((acc: any, key) => acc?.[key], eventData?.data);
      if (value === undefined || value === null) return false;
      concatenated += String(value);
    }
    concatenated += String(eventData.timestamp) + secret;

    const expected = Buffer.from(crypto.createHash('sha256').update(concatenated).digest('hex'));
    const received = Buffer.from(String(checksum).toLowerCase());
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
  }

  async confirmTransaction(transactionId: string, authUserId: string) {
    const base = (process.env.WOMPI_PUBLIC_KEY ?? '').startsWith('pub_test_')
      ? 'https://sandbox.wompi.co/v1'
      : 'https://production.wompi.co/v1';

    const res = await fetch(`${base}/transactions/${encodeURIComponent(transactionId)}`);
    if (!res.ok) throw new NotFoundException('Transacción no encontrada en Wompi');

    const transaction = (await res.json())?.data;
    const reference: string | undefined = transaction?.reference;
    if (!reference) throw new NotFoundException('Transacción sin referencia');

    await this.getStatusByReference(reference, authUserId);
    await this.handleWompiWebhook({ event: 'transaction.updated', data: { transaction } });
    return this.getStatusByReference(reference, authUserId);
  }

  async getStatusByReference(reference: string, authUserId: string) {
    if (!reference.startsWith('ATLETA-GYM-')) throw new NotFoundException('Referencia no válida');

    const membership = await this.userMembershipRepository.findOne({
      where: { id: reference.replace('ATLETA-GYM-', '') },
      relations: { person: true },
    });
    if (!membership) throw new NotFoundException('Transacción no encontrada');

    if (String(membership.person?.user_id) !== String(authUserId)) {
      throw new ForbiddenException('No tienes acceso a esta transacción');
    }

    return {
      reference,
      paymentStatus: membership.paymentStatus,
      endDate: membership.endDate,
    };
  }

  async findAllForAdmin(
    filter?: 'all' | 'active' | 'expiring' | 'expired' | 'exhausted' | 'pending',
    search?: string,
  ) {
    const memberships = await this.userMembershipRepository.find({
      relations: { person: true, membershipPlan: true },
      order: { createdAt: 'DESC' },
    });

    const now = new Date();
    const term = (search ?? '').trim().toLowerCase();

    return memberships
      .map((m) => ({
        ...m,
        evaluation: evaluateMembership(m, now),
      }))
      .filter((item) => {
        if (term) {
          const fullName =
            `${item.person?.firstName ?? ''} ${item.person?.firstLastName ?? ''}`.toLowerCase();
          const doc = (item.person?.documentNumber ?? '').toLowerCase();
          const planName = (item.membershipPlan?.name ?? '').toLowerCase();
          if (!fullName.includes(term) && !doc.includes(term) && !planName.includes(term)) {
            return false;
          }
        }

        switch (filter) {
          case 'active':
            return (
              item.evaluation.effectiveStatus === 'ACTIVE' ||
              item.evaluation.effectiveStatus === 'EXPIRING_SOON'
            );
          case 'expiring':
            return item.evaluation.effectiveStatus === 'EXPIRING_SOON';
          case 'expired':
            return item.evaluation.effectiveStatus === 'EXPIRED';
          case 'exhausted':
            return item.evaluation.effectiveStatus === 'EXHAUSTED';
          case 'pending':
            return item.evaluation.effectiveStatus === 'PENDING_PAYMENT';
          default:
            return true;
        }
      });
  }
}