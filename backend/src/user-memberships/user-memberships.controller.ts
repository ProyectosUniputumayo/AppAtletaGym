import {
  Controller,
  Post,
  Body,
  Req,
  Get,
  Param,
  UseGuards,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import { UserMembershipsService } from './user-memberships.service.js';
import { CreateUserMembershipDto } from './dtos/create-user-membership.dto.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';

@ApiTags('User Memberships & Payments (Membresías y Pagos)')
@Controller('user-memberships')
export class UserMembershipsController {
  constructor(
    private readonly userMembershipsService: UserMembershipsService,
    private readonly jwtService: JwtService,
  ) {}

  @Post('checkout')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Checkout unificado (Soporta Clientes Presenciales en recepción, Web Logueados y Pre-registro de Invitados)',
  })
  async createCheckout(@Body() dto: CreateUserMembershipDto, @Req() req: any) {
    let authUserId: string | undefined = undefined;
    let isStaff = false;

    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      try {
        const payload = this.jwtService.verify(token);
        authUserId = payload.sub || payload.id || payload.user_id;
        const roles: string[] = Array.isArray(payload.roles) ? payload.roles : [];
        isStaff = roles.some((r) => ['Admin', 'SuperAdmin'].includes(r));
      } catch {
        // Si el token es inválido o expiró, se ignora para permitir flujo por cédula
      }
    }

    return await this.userMembershipsService.createCheckoutOrManual(
      dto,
      authUserId ? String(authUserId) : undefined,
      isStaff,
    );
  }

  @Post('confirm/:transactionId')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Confirma un pago consultando la transacción en Wompi (respaldo del webhook)',
  })
  async confirm(@Param('transactionId') transactionId: string, @Req() req: any) {
    const authUserId = this.extractAuthUserId(req);
    if (!authUserId) throw new UnauthorizedException('Debe iniciar sesión');
    return await this.userMembershipsService.confirmTransaction(transactionId, authUserId);
  }

  @Get('status/:reference')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Estado de pago de una referencia de Wompi del usuario autenticado' })
  async getStatus(@Param('reference') reference: string, @Req() req: any) {
    const authUserId = this.extractAuthUserId(req);
    if (!authUserId) throw new UnauthorizedException('Debe iniciar sesión');
    return await this.userMembershipsService.getStatusByReference(reference, authUserId);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtiene la membresía activa del usuario autenticado' })
  async getMyMembership(@Req() req: any) {
    const authUserId = this.extractAuthUserId(req);
    if (!authUserId) throw new UnauthorizedException('Debe iniciar sesión');
    return await this.userMembershipsService.getMyMembership(authUserId);
  }

  @Get('me/history')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtiene el historial de membresías del usuario autenticado' })
  async getMyMembershipHistory(@Req() req: any) {
    const authUserId = this.extractAuthUserId(req);
    if (!authUserId) throw new UnauthorizedException('Debe iniciar sesión');
    return await this.userMembershipsService.getMyMembershipHistory(authUserId);
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin', 'SuperAdmin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar membresías con estado efectivo y filtros para recepción/admin' })
  async getAdminMemberships(
    @Query('filter') filter?: 'all' | 'active' | 'expiring' | 'expired' | 'exhausted' | 'pending',
    @Query('search') search?: string,
  ) {
    return await this.userMembershipsService.findAllForAdmin(filter, search);
  }

  private extractAuthUserId(req: any): string | undefined {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      try {
        const payload = this.jwtService.verify(token);
        return String(payload.sub || payload.id || payload.user_id);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}