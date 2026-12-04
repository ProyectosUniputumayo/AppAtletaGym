import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PersonEntity } from './entities/person.entity.js';
import { UpdatePeopleDto } from './dtos/update-people.dto.js';
import { STAFF_ROLES } from '../config/roles.constants.js';
import {
  generateUniqueFiveDigitCode,
  generateCardQrDataUrl,
} from './helpers/access-code.helper.js';

@Injectable()
export class PeopleService {
  constructor(
    @InjectRepository(PersonEntity)
    private readonly personRepository: Repository<PersonEntity>,
  ) {}

  async create(dto: {
    user_id?: number;
    documentNumber?: string;
    accessCode?: string;
    firstName: string;
    firstLastName: string;
    cellphone?: string;
    address?: string;
    gender?: string;
    avatarUrl?: string;
  }) {
    const accessCode =
      dto.accessCode?.trim() || (await generateUniqueFiveDigitCode(this.personRepository));

    const newPerson = this.personRepository.create({
      ...dto,
      accessCode,
    });
    return await this.personRepository.save(newPerson);
  }

  async obtenerPersonas(): Promise<PersonEntity[]> {
    const personas = await this.personRepository.find({ relations: { user: true } });
    if (personas.length === 0) {
      throw new NotFoundException('No hay personas registradas');
    }
    return personas;
  }

  async obtenerPersonaPorUserId(userId: number): Promise<PersonEntity> {
    const persona = await this.personRepository.findOne({
      where: { user_id: userId },
      relations: { user: true },
    });
    if (!persona) {
      throw new NotFoundException('Persona no encontrada para este usuario');
    }
    return persona;
  }

  async obtenerPersonaPorDocumento(documentNumber: string): Promise<PersonEntity> {
    const cleanDoc = documentNumber.replace(/\D/g, '').trim();
    const persona = await this.personRepository.findOne({
      where: { documentNumber: cleanDoc },
      relations: { user: true },
    });
    if (!persona) {
      throw new NotFoundException('Persona no encontrada con este número de documento');
    }
    return persona;
  }

  async obtenerPersonaPorCodigoODocumento(codeOrDocument: string): Promise<PersonEntity | null> {
    const digits = codeOrDocument.replace(/\D/g, '').trim();
    if (!digits) return null;

    if (digits.length === 5) {
      const byCode = await this.personRepository.findOne({
        where: { accessCode: digits },
        relations: { user: true },
      });
      if (byCode) return byCode;
    }

    return await this.personRepository.findOne({
      where: { documentNumber: digits },
      relations: { user: true },
    });
  }

  async obtenerPersonaPorId(id: number): Promise<PersonEntity> {
    const persona = await this.personRepository.findOne({
      where: { id },
      relations: { user: true },
    });
    if (!persona) {
      throw new NotFoundException('Persona no encontrada');
    }
    return persona;
  }

  async obtenerTarjetaPorId(id: number, currentUser?: any) {
    const persona = await this.obtenerPersonaPorId(Number(id));

    if (currentUser) {
      const userRoles: string[] = Array.isArray(currentUser?.roles) ? currentUser.roles : [];
      const isOwner =
        persona.user_id !== undefined && Number(persona.user_id) === Number(currentUser?.user_id);
      const isStaff = userRoles.some((role) => STAFF_ROLES.includes(role as any));

      if (!isOwner && !isStaff) {
        throw new ForbiddenException('No tienes permisos para consultar esta tarjeta');
      }
    }

    if (!persona.accessCode) {
      persona.accessCode = await generateUniqueFiveDigitCode(this.personRepository);
      await this.personRepository.save(persona);
    }

    const qr = await generateCardQrDataUrl(persona.accessCode);

    return {
      personId: persona.id,
      fullName: `${persona.firstName} ${persona.firstLastName}`.trim(),
      documentNumber: persona.documentNumber,
      ...qr,
    };
  }

  async actualizarPersona(
    idFromParam: number,
    dto: UpdatePeopleDto & { documentNumber?: string; isStudentDiscount?: boolean },
    currentUser: any,
  ) {
    const persona = await this.personRepository.findOne({ where: { id: Number(idFromParam) } });
    if (!persona) {
      throw new NotFoundException('Persona no encontrada');
    }

    const userRoles: string[] = Array.isArray(currentUser?.roles) ? currentUser.roles : [];
    const isOwner =
      persona.user_id !== undefined && Number(persona.user_id) === Number(currentUser?.user_id);
    const isStaff = userRoles.some((role) => STAFF_ROLES.includes(role as any));

    if (!isOwner && !isStaff) {
      throw new ForbiddenException('No tienes permisos para actualizar esta persona');
    }

    if (dto.documentNumber && isStaff) {
      persona.documentNumber = dto.documentNumber.replace(/\D/g, '').trim();
    }
    if (typeof dto.isStudentDiscount === 'boolean' && isStaff) {
      persona.isStudentDiscount = dto.isStudentDiscount;
    }
    if (dto.firstName !== undefined) persona.firstName = dto.firstName;
    if (dto.firstLastName !== undefined) persona.firstLastName = dto.firstLastName;
    if (dto.cellphone !== undefined) persona.cellphone = dto.cellphone;
    if (dto.address !== undefined) persona.address = dto.address;
    if (dto.gender !== undefined) persona.gender = dto.gender;
    if (dto.avatarUrl !== undefined) persona.avatarUrl = dto.avatarUrl;

    if (!persona.accessCode) {
      persona.accessCode = await generateUniqueFiveDigitCode(this.personRepository);
    }

    await this.personRepository.save(persona);
    return { message: 'Información de la persona actualizada correctamente', person: persona };
  }
}