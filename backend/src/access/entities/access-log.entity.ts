import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { PersonEntity } from '../../people/entities/person.entity.js';
import { UserMembershipEntity } from '../../user-memberships/entities/user-membership.entity.js';

export type AccessDecision = 'ALLOWED' | 'WARNING_EXPIRING' | 'DENIED';
export type AccessMethod = 'camera' | 'manual';

@Entity('access_logs')
export class AccessLogEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 30, name: 'document_number' })
  documentNumber: string;

  @Column({ type: 'int', nullable: true, name: 'person_id' })
  personId?: number;

  @ManyToOne(() => PersonEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'person_id' })
  person?: PersonEntity;

  @Column({ type: 'varchar', length: 36, nullable: true, name: 'membership_id' })
  membershipId?: string;

  @ManyToOne(() => UserMembershipEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'membership_id' })
  membership?: UserMembershipEntity;

  @Column({ type: 'boolean', name: 'access_granted' })
  accessGranted: boolean;

  @Column({ type: 'varchar', length: 24 })
  decision: AccessDecision;

  @Column({ type: 'varchar', length: 255 })
  reason: string;

  @Column({ type: 'varchar', length: 16, default: 'camera' })
  method: AccessMethod;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}