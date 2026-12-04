const BOGOTA_TIME_ZONE = 'America/Bogota';

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BOGOTA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Devuelve la fecha calendario en Bogotá como 'YYYY-MM-DD'.
 * Se usa para que un "día" empiece y termine a medianoche de Bogotá,
 * sin depender de la zona horaria del servidor.
 */
export function getBogotaDayKey(date: Date = new Date()): string {
  const parts = dayKeyFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '0000';
  const month = parts.find((part) => part.type === 'month')?.value ?? '00';
  const day = parts.find((part) => part.type === 'day')?.value ?? '00';
  return `${year}-${month}-${day}`;
}

/**
 * Diferencia en días calendario entre dos claves 'YYYY-MM-DD'.
 * Positivo si `toKey` es posterior a `fromKey`.
 */
export function daysBetweenDayKeys(fromKey: string, toKey: string): number {
  const from = Date.parse(`${fromKey}T00:00:00Z`);
  const to = Date.parse(`${toKey}T00:00:00Z`);

  if (Number.isNaN(from) || Number.isNaN(to)) {
    return 0;
  }

  return Math.round((to - from) / 86_400_000);
}
