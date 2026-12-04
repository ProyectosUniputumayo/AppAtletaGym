import { IsString, IsNotEmpty, IsOptional, IsIn } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class VerifyDocumentDto {
  @ApiProperty({ example: '1002345678', description: 'Número de cédula o tarjeta detectado' })
  @IsString()
  @IsNotEmpty({ message: 'El número de documento es obligatorio' })
  documentNumber: string;

  @ApiPropertyOptional({ enum: ['camera', 'manual'], default: 'camera' })
  @IsOptional()
  @IsIn(['camera', 'manual'])
  method?: 'camera' | 'manual';
}