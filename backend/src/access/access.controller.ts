import { Controller, Post, Get, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AccessService } from './access.service.js';
import { VerifyDocumentDto } from './dtos/verify-document.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';

@ApiTags('access (Control de Acceso en Recepción)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Admin', 'SuperAdmin')
@Controller('access')
export class AccessController {
  constructor(private readonly accessService: AccessService) {}

  @Post('verify-document')
  @ApiOperation({ summary: 'Verifica cédula/tarjeta detectada, valida vigencia y descuenta sesión si aplica' })
  async verifyDocument(@Body() dto: VerifyDocumentDto) {
    return await this.accessService.verifyDocument(dto.documentNumber, dto.method ?? 'camera');
  }

  @Get('logs')
  @ApiOperation({ summary: 'Últimos registros de verificación y acceso en recepción' })
  async getLogs(@Query('limit') limit?: string) {
    const parsed = limit ? Math.min(Math.max(Number(limit) || 25, 1), 100) : 25;
    return await this.accessService.getRecentLogs(parsed);
  }
}