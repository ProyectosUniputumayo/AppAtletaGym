import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MongooseModule } from '@nestjs/mongoose';
import { DB_DATABASE, DB_HOST, DB_PASSWORD, DB_PORT, DB_USER } from './config/constants.js';
import { UsersModule } from './users/users.module.js';
import { RolesModule } from './roles/roles.module.js';
import { PeopleModule } from './people/people.module.js';
import { AuthModule } from './auth/auth.module.js';
import { MembershipPlansModule } from './membership-plans/membership-plans.module.js';
import { UserMembershipsModule } from './user-memberships/user-memberships.module.js';
import { DatabaseSeeder } from './database/database.seeder.js';
import { I18nModule } from './i18n/i18n.module.js';
import { AccessModule } from './access/app.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: '.env',
      isGlobal: true,
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        uri: configService.get<string>('MONGODB_URI') || 'mongodb://localhost:27017/atleta-gym-db',
        lazyConnection: true,
      }),
      inject: [ConfigService],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'mysql',
        host: configService.get<string>(DB_HOST),
        port: configService.get<number>(DB_PORT) ?? 3306,
        username: configService.get<string>(DB_USER),
        password: configService.get<string>(DB_PASSWORD),
        database: configService.get<string>(DB_DATABASE),
        autoLoadEntities: true,
        synchronize: true,
        logging: false,
      }),
      inject: [ConfigService],
    }),
    UsersModule,
    RolesModule,
    PeopleModule,
    AuthModule,
    MembershipPlansModule,
    UserMembershipsModule,
    I18nModule,
    AccessModule,
  ],
  controllers: [],
  providers: [DatabaseSeeder],
})
export class AppModule {}