import { randomInt } from 'crypto';
import { Repository } from 'typeorm';
import * as QRCode from 'qrcode';
import { PersonEntity } from '../entities/person.entity.js';

export async function generateUniqueFiveDigitCode(
  personRepository: Repository<PersonEntity>,
): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = randomInt(0, 100000).toString().padStart(5, '0');
    const exists = await personRepository.exists({ where: { accessCode: code } });
    if (!exists) {
      return code;
    }
  }
  throw new Error('No se pudo generar un código único de 5 dígitos');
}

export async function generateCardQrDataUrl(accessCode: string): Promise<{
  accessCode: string;
  qrPayload: string;
  qrDataUrl: string;
}> {
  const normalizedCode = accessCode.trim();
  // El QR responde directamente a los 5 dígitos del código
  const qrPayload = normalizedCode;

  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 256,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  return {
    accessCode: normalizedCode,
    qrPayload,
    qrDataUrl,
  };
}