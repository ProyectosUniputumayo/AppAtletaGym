import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessController } from './access.controller.js';
import { AccessService } from './access.service.js';
import { AccessLogEntity } from './entities/access-log.entity.js';
import { PersonEntity } from '../people/entities/person.entity.js';
import { UserMembershipEntity } from '../user-memberships/entities/user-membership.entity.js';
import { PeopleModule } from '../people/people.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccessLogEntity, PersonEntity, UserMembershipEntity]),
    PeopleModule,
  ],
  controllers: [AccessController],
  providers: [AccessService],
  exports: [AccessService],
})
export class AccessModule {}