import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  History,
  KeyRound,
  QrCode,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import api, { getApiErrorMessage } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  useToast,
  PageHeader,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Button,
  Input,
  EmptyState,
  FadeIn,
  Table,
  type TableColumn,
} from '@/shared';

interface VerifyAccessResponse {
  allowed?: boolean;
  accessGranted?: boolean;
  status?: string;
  message?: string;
  reason?: string;
  person?: {
    id: number;
    firstName: string;
    firstLastName: string;
    documentNumber?: string | null;
    accessCode?: string | null;
  };
  membership?: {
    id: string;
    planName?: string;
    membershipPlan?: { name?: string };
    endDate?: string;
    sessionsRemaining?: number | null;
    daysRemaining?: number;
  };
  cooldown?: boolean;
}

interface AccessLogRow {
  id: number | string;
  createdAt?: string;
  created_at?: string;
  accessedAt?: string;
  allowed?: boolean;
  status?: string;
  reason?: string;
  documentOrCode?: string;
  person?: {
    firstName?: string;
    firstLastName?: string;
    documentNumber?: string | null;
    accessCode?: string | null;
  };
}

/**
 * Extrae el código o documento si el lector QR envía un payload estructurado
 * (por ejemplo JSON con accessCode/documentNumber o prefijo "ATLETA:12345").
 */
function normalizeScannedInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.accessCode === 'string' && parsed.accessCode.trim()) {
        return parsed.accessCode.trim();
      }
      if (typeof parsed.code === 'string' && parsed.code.trim()) {
        return parsed.code.trim();
      }
      if (typeof parsed.documentNumber === 'string' && parsed.documentNumber.trim()) {
        return parsed.documentNumber.trim();
      }
    } catch {
      // Si no es JSON válido, se envía tal cual
    }
  }

  if (trimmed.includes(':')) {
    const lastPart = trimmed.split(':').pop()?.trim();
    if (lastPart) return lastPart;
  }

  return trimmed;
}

export function AccessControlPage() {
  const { t, i18n } = useTranslation('gym');
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<number | null>(null);
  const lastDetectedRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });

  const [identifier, setIdentifier] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastDetectedRaw, setLastDetectedRaw] = useState<string | null>(null);

  const [lastResult, setLastResult] = useState<{
    granted: boolean;
    title: string;
    detail: string;
    data?: VerifyAccessResponse;
    checkedAt: Date;
  } | null>(null);

  const isStaff = hasPermission('users:*');

  const logsQuery = useQuery({
    queryKey: ['access-logs'],
    queryFn: async () => (await api.get<AccessLogRow[]>('/access')).data,
    enabled: isStaff,
    retry: 0,
  });

  const verifyMutation = useMutation({
    mutationFn: async (cleanValue: string) => {
      const payload = {
        documentNumber: cleanValue,
        code: cleanValue,
      };
      return (await api.post<VerifyAccessResponse>('/access/verify-document', payload)).data;
    },
    onSuccess: (res) => {
      const granted =
        res.allowed !== undefined
          ? Boolean(res.allowed)
          : res.accessGranted !== undefined
            ? Boolean(res.accessGranted)
            : res.status?.toLowerCase() !== 'denied' && res.status?.toLowerCase() !== 'rejected';

      const personName = res.person
        ? `${res.person.firstName ?? ''} ${res.person.firstLastName ?? ''}`.trim()
        : '';

      const title = granted
        ? personName || t('access.grantedTitle', { defaultValue: 'Acceso permitido' })
        : personName || t('access.deniedTitle', { defaultValue: 'Acceso denegado' });

      const detail =
        res.message ??
        res.reason ??
        (granted
          ? t('access.grantedDefault', { defaultValue: 'Membresía vigente verificada' })
          : t('access.deniedDefault', { defaultValue: 'No cumple requisitos de ingreso' }));

      setLastResult({
        granted,
        title,
        detail,
        data: res,
        checkedAt: new Date(),
      });

      setIdentifier('');
      if (!cameraActive) {
        inputRef.current?.focus();
      }
      void queryClient.invalidateQueries({ queryKey: ['access-logs'] });
    },
    onError: (err) => {
      const msg = getApiErrorMessage(
        err,
        t('access.verifyError', { defaultValue: 'No se pudo validar el ingreso' }),
      );
      setLastResult({
        granted: false,
        title: t('access.deniedTitle', { defaultValue: 'Acceso denegado' }),
        detail: msg,
        checkedAt: new Date(),
      });
      toast.error(msg);
      setIdentifier('');
      if (!cameraActive) {
        inputRef.current?.focus();
      }
    },
  });

  const isMutatingRef = useRef(false);
  isMutatingRef.current = verifyMutation.isPending;

  const triggerVerify = useCallback(
    (rawValue: string) => {
      const clean = normalizeScannedInput(rawValue);
      if (!clean || isMutatingRef.current) return;
      verifyMutation.mutate(clean);
    },
    [verifyMutation],
  );

  const stopCamera = useCallback(() => {
    if (scanIntervalRef.current !== null) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setLastDetectedRaw(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        t('access.cameraNotSupported', {
          defaultValue: 'Este navegador o contexto no permite acceder a la cámara.',
        }),
      );
      return;
    }

    stopCamera();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setCameraActive(true);

      scanIntervalRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || isMutatingRef.current) return;

        const width = video.videoWidth || 640;
        const height = video.videoHeight || 480;
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);

        const code = jsQR(imageData.data, width, height, {
          inversionAttempts: 'attemptBoth',
        });

        const rawValue = code?.data?.trim();
        if (!rawValue) return;

        const now = Date.now();
        const isSameRecent =
          lastDetectedRef.current.value === rawValue &&
          now - lastDetectedRef.current.at < 3000;

        if (isSameRecent) return;

        lastDetectedRef.current = { value: rawValue, at: now };
        setLastDetectedRaw(rawValue);
        triggerVerify(rawValue);
      }, 250);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : t('access.cameraError', {
              defaultValue: 'No se pudo abrir la cámara. Revisa permisos en el navegador.',
            });
      setCameraError(msg);
      setCameraActive(false);
    }
  }, [stopCamera, t, triggerVerify]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  if (!isStaff) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title={t('users.noAccess')}
        description={t('users.noAccessDesc')}
      />
    );
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!identifier.trim()) return;
    triggerVerify(identifier);
  }

  const logColumns: TableColumn<AccessLogRow>[] = [
    {
      key: 'time',
      label: t('access.colTime', { defaultValue: 'Fecha y hora' }),
      render: (row) => {
        const rawDate = row.accessedAt ?? row.createdAt ?? row.created_at;
        return rawDate ? new Date(rawDate).toLocaleString(i18n.language) : '—';
      },
    },
    {
      key: 'person',
      label: t('access.colPerson', { defaultValue: 'Afiliado' }),
      render: (row) => (
        <div>
          <p className="font-medium text-gray-900 dark:text-gray-100">
            {row.person
              ? `${row.person.firstName ?? ''} ${row.person.firstLastName ?? ''}`.trim() || '—'
              : row.documentOrCode || '—'}
          </p>
          {row.person && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {row.person.documentNumber ? `CC ${row.person.documentNumber}` : ''}
              {row.person.accessCode ? ` · Cód ${row.person.accessCode}` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'result',
      label: t('access.colResult', { defaultValue: 'Resultado' }),
      render: (row) => {
        const ok =
          row.allowed !== undefined
            ? Boolean(row.allowed)
            : row.status?.toLowerCase() === 'allowed' || row.status?.toLowerCase() === 'granted';
        return (
          <Badge variant={ok ? 'green' : 'red'}>
            {ok
              ? t('access.statusAllowed', { defaultValue: 'Permitido' })
              : t('access.statusDenied', { defaultValue: 'Denegado' })}
          </Badge>
        );
      },
    },
    {
      key: 'reason',
      label: t('access.colDetail', { defaultValue: 'Detalle' }),
      render: (row) => row.reason || '—',
    },
  ];

  const planName =
    lastResult?.data?.membership?.planName ??
    lastResult?.data?.membership?.membershipPlan?.name;

  return (
    <FadeIn>
      {/* Elementos fuera de pantalla para capturar frames sin mostrar video en la UI */}
      <video
        ref={videoRef}
        playsInline
        muted
        aria-hidden="true"
        className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
      />
      <canvas ref={canvasRef} aria-hidden="true" className="hidden" />

      <div className="space-y-6">
        <PageHeader
          title={t('access.title', { defaultValue: 'Control de Acceso' })}
          subtitle={t('access.subtitle', {
            defaultValue: 'Verifica ingresos con cámara fija QR, código de 5 dígitos o cédula',
          })}
          actions={
            <Button
              variant={cameraActive ? 'danger' : 'outline'}
              leftIcon={
                cameraActive ? (
                  <CameraOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Camera className="h-4 w-4" aria-hidden="true" />
                )
              }
              onClick={() => {
                if (cameraActive) {
                  stopCamera();
                } else {
                  void startCamera();
                }
              }}
            >
              {cameraActive
                ? t('access.stopCamera', { defaultValue: 'Detener escáner' })
                : t('access.openCamera', { defaultValue: 'Activar escáner QR' })}
            </Button>
          }
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Formulario + Estado de cámara fija */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle icon={QrCode} tone="brand">
                {t('access.scanCardTitle', { defaultValue: 'Validar ingreso' })}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-xs dark:border-gray-800 dark:bg-gray-900/70">
                <div className="flex items-center gap-2">
                  <span
                    className={[
                      'h-2.5 w-2.5 rounded-full',
                      cameraActive ? 'animate-pulse bg-emerald-500' : 'bg-gray-400',
                    ].join(' ')}
                  />
                  <span className="font-medium text-gray-800 dark:text-gray-200">
                    {cameraActive
                      ? t('access.fixedCameraActive', {
                          defaultValue: 'Cámara fija activa · Presenta el QR',
                        })
                      : t('access.fixedCameraIdle', {
                          defaultValue: 'Cámara fija en espera',
                        })}
                  </span>
                </div>
                {lastDetectedRaw && (
                  <span className="max-w-[9rem] truncate font-mono text-[11px] text-brand-600 dark:text-brand-400">
                    {lastDetectedRaw}
                  </span>
                )}
              </div>

              {cameraError && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {cameraError}
                </p>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  ref={inputRef}
                  autoFocus={!cameraActive}
                  label={t('access.inputLabel', {
                    defaultValue: 'Cédula, código de 5 dígitos o QR',
                  })}
                  placeholder={t('access.inputPlaceholder', {
                    defaultValue: 'Ej. 48291 o 1085123456',
                  })}
                  icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                />

                <div className="flex gap-2">
                  <Button
                    type="submit"
                    className="flex-1"
                    size="lg"
                    isLoading={verifyMutation.isPending}
                    disabled={!identifier.trim()}
                    leftIcon={<UserCheck className="h-4 w-4" aria-hidden="true" />}
                  >
                    {t('access.verifyBtn', { defaultValue: 'Verificar acceso' })}
                  </Button>
                  {lastResult && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={() => {
                        setLastResult(null);
                        setIdentifier('');
                        setLastDetectedRaw(null);
                        inputRef.current?.focus();
                      }}
                      aria-label={t('ui.clear', { defaultValue: 'Limpiar' })}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>

                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t('access.scannerHint', {
                    defaultValue:
                      'Con el escáner activo basta acercar el QR a la cámara; también admite lector USB o ingreso manual.',
                  })}
                </p>
              </form>
            </CardContent>
          </Card>

          {/* Resultado de validación */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle
                icon={UserCheck}
                tone={lastResult ? (lastResult.granted ? 'emerald' : 'red') : 'gray'}
              >
                {t('access.resultCardTitle', { defaultValue: 'Estado de verificación' })}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!lastResult ? (
                <EmptyState
                  icon={QrCode}
                  title={t('access.waitingTitle', { defaultValue: 'Esperando lectura o código' })}
                  description={t('access.waitingDesc', {
                    defaultValue:
                      'Presenta el QR frente a la cámara fija o digita una cédula/código de 5 dígitos para validar.',
                  })}
                />
              ) : (
                <div
                  role="status"
                  aria-live="polite"
                  className={[
                    'rounded-2xl border-2 p-5 transition-all',
                    lastResult.granted
                      ? 'border-emerald-500/70 bg-emerald-50/70 dark:border-emerald-500/50 dark:bg-emerald-950/30'
                      : 'border-red-500/70 bg-red-50/70 dark:border-red-500/50 dark:bg-red-950/30',
                  ].join(' ')}
                >
                  <div className="flex items-start gap-4">
                    <div
                      className={[
                        'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white',
                        lastResult.granted ? 'bg-emerald-600' : 'bg-red-600',
                      ].join(' ')}
                    >
                      {lastResult.granted ? (
                        <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-8 w-8" aria-hidden="true" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={lastResult.granted ? 'green' : 'red'}>
                          {lastResult.granted
                            ? t('access.badgeGranted', { defaultValue: 'PASA' })
                            : t('access.badgeDenied', { defaultValue: 'NO PASA' })}
                        </Badge>
                        {lastResult.data?.cooldown && (
                          <Badge variant="amber">
                            {t('access.cooldownBadge', { defaultValue: 'Reingreso en cooldown' })}
                          </Badge>
                        )}
                        <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {lastResult.checkedAt.toLocaleTimeString(i18n.language)}
                        </span>
                      </div>

                      <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                        {lastResult.title}
                      </h3>
                      <p className="text-sm text-gray-700 dark:text-gray-300">{lastResult.detail}</p>
                    </div>
                  </div>

                  {(lastResult.data?.person || lastResult.data?.membership) && (
                    <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-200/80 pt-4 text-sm dark:border-gray-800 sm:grid-cols-4">
                      {lastResult.data?.person?.documentNumber && (
                        <div>
                          <dt className="text-xs text-gray-500 dark:text-gray-400">
                            {t('home.document')}
                          </dt>
                          <dd className="font-semibold text-gray-900 dark:text-gray-100">
                            {lastResult.data.person.documentNumber}
                          </dd>
                        </div>
                      )}
                      {lastResult.data?.person?.accessCode && (
                        <div>
                          <dt className="text-xs text-gray-500 dark:text-gray-400">
                            {t('access.codeLabel', { defaultValue: 'Código 5 dígitos' })}
                          </dt>
                          <dd className="font-mono text-base font-bold text-brand-600 dark:text-brand-400">
                            {lastResult.data.person.accessCode}
                          </dd>
                        </div>
                      )}
                      {planName && (
                        <div>
                          <dt className="text-xs text-gray-500 dark:text-gray-400">
                            {t('membership.colPlan')}
                          </dt>
                          <dd className="font-semibold text-gray-900 dark:text-gray-100">
                            {planName}
                          </dd>
                        </div>
                      )}
                      {lastResult.data?.membership?.endDate && (
                        <div>
                          <dt className="text-xs text-gray-500 dark:text-gray-400">
                            {t('membership.colEnd')}
                          </dt>
                          <dd className="font-semibold text-gray-900 dark:text-gray-100">
                            {new Date(lastResult.data.membership.endDate).toLocaleDateString(
                              i18n.language,
                            )}
                          </dd>
                        </div>
                      )}
                      {lastResult.data?.membership?.sessionsRemaining != null && (
                        <div>
                          <dt className="text-xs text-gray-500 dark:text-gray-400">
                            {t('hero.sessionsLeft')}
                          </dt>
                          <dd className="font-semibold text-gray-900 dark:text-gray-100">
                            {lastResult.data.membership.sessionsRemaining}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Historial reciente de accesos si el endpoint GET /access existe */}
        {!logsQuery.isError && (
          <Card>
            <CardHeader>
              <CardTitle icon={History} tone="gray">
                {t('access.logsTitle', { defaultValue: 'Historial reciente de accesos' })}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table<AccessLogRow>
                columns={logColumns}
                rows={logsQuery.data ?? []}
                rowKey={(r) => r.id}
                loading={logsQuery.isLoading}
                emptyIcon={History}
                emptyTitle={t('access.noLogs', { defaultValue: 'Aún no hay registros de acceso' })}
                emptyDescription={t('access.noLogsDesc', {
                  defaultValue: 'Los ingresos validados aparecerán aquí.',
                })}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </FadeIn>
  );
}

export default AccessControlPage;