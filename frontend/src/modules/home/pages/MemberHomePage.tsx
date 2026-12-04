import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  CreditCard,
  Flame,
  Mail,
  Maximize2,
  Printer,
  QrCode,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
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
  Modal,
  FadeIn,
} from '@/shared';

interface PersonProfile {
  id: number | string;
  firstName?: string;
  firstLastName?: string;
  documentNumber?: string | null;
  cellphone?: string | null;
  gender?: string | null;
  address?: string | null;
  accessCode?: string | null;
  qrDataUrl?: string | null;
  isStudent?: boolean;
  universityAgreement?: string | null;
  userId?: number | string | null;
  user?: {
    id?: number | string;
    email?: string;
  } | null;
}

interface MemberMembership {
  id: string;
  startDate: string;
  endDate: string;
  amountPaid: number | string;
  paymentStatus: string;
  sessionsRemaining?: number | null;
  lastAccessDay?: string | null;
  membershipPlan?: {
    id?: string;
    name?: string;
    planType?: 'time' | 'sessions';
    durationDays?: number;
    sessions?: number | null;
  };
  person?: PersonProfile;
  evaluation?: {
    effectiveStatus?: string;
    isUsableForAccess?: boolean;
    daysRemaining?: number;
    calendarDaysRemaining?: number;
    dayConsumedToday?: boolean;
    sessionsRemaining?: number | null;
    reason?: string;
  };
}

interface PersonCardResponse {
  id?: number | string;
  firstName?: string;
  firstLastName?: string;
  documentNumber?: string | null;
  accessCode?: string | null;
  qrDataUrl?: string | null;
}

export function MemberHomePage() {
  const { t, i18n } = useTranslation('gym');
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [qrZoomOpen, setQrZoomOpen] = useState(false);

  // 1. Membresía activa del socio
  const myMembershipQuery = useQuery({
    queryKey: ['my-membership'],
    queryFn: async () => (await api.get<MemberMembership | null>('/user-memberships/me')).data,
    retry: 0,
  });

  // 2. Historial como respaldo si /me viene vacío
  const historyQuery = useQuery({
    queryKey: ['my-membership-history'],
    queryFn: async () => (await api.get<MemberMembership[]>('/user-memberships/me/history')).data,
    retry: 0,
  });

  // 3. Datos de persona asociada al usuario autenticado
  const peopleQuery = useQuery({
    queryKey: ['my-person-profile', user?.id, user?.email],
    queryFn: async () => {
      try {
        return (await api.get<PersonProfile[]>('/people')).data;
      } catch {
        return [] as PersonProfile[];
      }
    },
    retry: 0,
  });

  const activeMembership = useMemo(() => {
    if (myMembershipQuery.data) return myMembershipQuery.data;
    const list = historyQuery.data ?? [];
    return (
      list
        .filter(
          (m) =>
            String(m.paymentStatus).toLowerCase() === 'paid' &&
            new Date(m.endDate).getTime() > Date.now(),
        )
        .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime())[0] ??
      list[0] ??
      null
    );
  }, [myMembershipQuery.data, historyQuery.data]);

  const personProfile = useMemo(() => {
    if (activeMembership?.person) return activeMembership.person;
    const list = peopleQuery.data ?? [];
    return (
      list.find(
        (p) =>
          (user?.id != null &&
            (String(p.userId ?? '') === String(user.id) ||
              String(p.user?.id ?? '') === String(user.id))) ||
          (user?.email && p.user?.email?.toLowerCase() === user.email.toLowerCase()),
      ) ?? null
    );
  }, [activeMembership, peopleQuery.data, user]);

  const personId = personProfile?.id;

  // 4. Tarjeta digital con código de 5 dígitos + QR escaneable
  const cardQuery = useQuery({
    queryKey: ['person-card', personId],
    queryFn: async () =>
      (await api.get<PersonCardResponse>(`/people/${personId}/card`)).data,
    enabled: personId != null,
    retry: 0,
  });

  const accessCode =
    cardQuery.data?.accessCode ?? personProfile?.accessCode ?? undefined;
  const qrDataUrl =
    cardQuery.data?.qrDataUrl ?? personProfile?.qrDataUrl ?? undefined;

  // Cálculo de la "Racha de Membresía" (fuego que se va reduciendo con los días)
  const streak = useMemo(() => {
    if (!activeMembership) {
      return {
        hasPlan: false,
        isActive: false,
        daysRemaining: 0,
        totalDays: 30,
        daysElapsed: 0,
        pctRemaining: 0,
        flameState: 'extinguished' as const,
        planName: t('membership.noActive', { defaultValue: 'Sin membresía activa' }),
      };
    }

    const now = Date.now();
    const startMs = new Date(activeMembership.startDate).getTime();
    const endMs = new Date(activeMembership.endDate).getTime();
    const dayMs = 1000 * 60 * 60 * 24;

    const rawTotalDays = Math.max(1, Math.round((endMs - startMs) / dayMs));
    const totalDays = activeMembership.membershipPlan?.durationDays
      ? Math.max(1, Number(activeMembership.membershipPlan.durationDays))
      : rawTotalDays;

    // El backend calcula los días por calendario (America/Bogota) y ya descuenta
    // el día de hoy si el atleta escaneó. Preferimos ese valor para que la
    // tarjeta impresa coincida con lo que ve recepción.
    const backendDays = activeMembership.evaluation?.daysRemaining;
    const daysRemaining =
      typeof backendDays === 'number'
        ? Math.max(0, backendDays)
        : Math.max(0, Math.ceil((endMs - now) / dayMs));

    const daysElapsed = Math.max(0, totalDays - daysRemaining);
    const isPaid = String(activeMembership.paymentStatus).toLowerCase() === 'paid';

    const isActive =
      typeof activeMembership.evaluation?.isUsableForAccess === 'boolean'
        ? activeMembership.evaluation.isUsableForAccess
        : isPaid && endMs > now;
    const pctRemaining = isActive
      ? Math.min(100, Math.max(4, Math.round((daysRemaining / totalDays) * 100)))
      : 0;

    let flameState: 'blazing' | 'steady' | 'ember' | 'extinguished' = 'blazing';
    if (!isActive || daysRemaining <= 0) {
      flameState = 'extinguished';
    } else if (daysRemaining <= 5 || pctRemaining <= 20) {
      flameState = 'ember';
    } else if (pctRemaining <= 55) {
      flameState = 'steady';
    }

    return {
      hasPlan: true,
      isActive,
      daysRemaining,
      totalDays,
      daysElapsed,
      pctRemaining,
      flameState,
      planName: activeMembership.membershipPlan?.name ?? 'Plan Activo',
    };
  }, [activeMembership, t]);

  const fullName =
    `${personProfile?.firstName ?? ''} ${personProfile?.firstLastName ?? ''}`.trim() ||
    user?.email?.split('@')[0] ||
    'Socio';
  const initial = fullName.charAt(0).toUpperCase();

  const hasAgreement = Boolean(
    personProfile?.isStudent ||
      personProfile?.universityAgreement ||
      activeMembership?.membershipPlan?.name?.toLowerCase().includes('uniputumayo'),
  );

  return (
    <FadeIn>
      <div className="space-y-6">
        <PageHeader
          title={t('home.title', { defaultValue: 'Mi cuenta' })}
          subtitle={t('home.subtitle', { defaultValue: 'Bienvenido a Atleta x Gym' })}
          actions={
            <Button
              variant="outline"
              leftIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
              onClick={() => navigate('/my-membership')}
            >
              {t('nav.membership', { defaultValue: 'Mi Membresía' })}
            </Button>
          }
        />

        {/* Fila principal: Pase QR Digital + Racha de Membresía (Fuego) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Tarjeta 1: Pase Digital QR y PIN de 5 dígitos */}
          <Card className="overflow-hidden border-brand-500/20 lg:col-span-5">
            <CardHeader className="border-b border-gray-100 bg-gradient-to-r from-brand-600 to-brand-700 text-white dark:border-gray-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5" aria-hidden="true" />
                  <span className="font-semibold tracking-tight">
                    {t('home.digitalPass', { defaultValue: 'Pase de Acceso Digital' })}
                  </span>
                </div>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider">
                  {streak.isActive
                    ? t('home.passReady', { defaultValue: 'Habilitado' })
                    : t('home.passInactive', { defaultValue: 'Inactivo' })}
                </span>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col items-center justify-between gap-4 pt-5 text-center">
              {qrDataUrl ? (
                <div className="group relative">
                  <button
                    type="button"
                    onClick={() => setQrZoomOpen(true)}
                    title={t('home.zoomQr', { defaultValue: 'Ampliar QR para escanear' })}
                    className="rounded-2xl border-2 border-gray-200 bg-white p-3 shadow-sm transition-transform hover:scale-[1.02] dark:border-gray-700"
                  >
                    <img
                      src={qrDataUrl}
                      alt="Código QR de ingreso"
                      className="h-44 w-44 object-contain"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrZoomOpen(true)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('home.enlargeQr', { defaultValue: 'Ampliar QR para escáner' })}
                  </button>
                </div>
              ) : (
                <div className="flex h-44 w-44 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-300 bg-gray-50 p-4 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-400">
                  <QrCode className="mb-2 h-10 w-10 text-gray-400" aria-hidden="true" />
                  {cardQuery.isLoading
                    ? t('ui.loading', { defaultValue: 'Cargando QR...' })
                    : t('home.qrNotGenerated', {
                        defaultValue: 'QR disponible al activar tu membresía',
                      })}
                </div>
              )}

              {/* Código PIN de 5 dígitos */}
              <div className="w-full rounded-2xl border border-gray-200 bg-gray-50/80 px-4 py-3 dark:border-gray-800 dark:bg-gray-800/50">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  {t('access.codeLabel', { defaultValue: 'Código PIN de 5 dígitos' })}
                </p>
                {accessCode ? (
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <span className="font-mono text-3xl font-extrabold tracking-[0.28em] text-gray-900 dark:text-white">
                      {accessCode}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Copiar código"
                      onClick={() => {
                        void navigator.clipboard.writeText(accessCode);
                        toast.success(
                          t('membership.codeCopied', { defaultValue: 'Código copiado' }),
                        );
                      }}
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                ) : (
                  <p className="mt-1 font-mono text-lg font-semibold text-gray-400">— — — — —</p>
                )}
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('home.scanInstruction', {
                  defaultValue:
                    'Presenta este QR en pantalla o impreso, o dicta tu código de 5 dígitos en recepción.',
                })}
              </p>
            </CardContent>
          </Card>

          {/* Tarjeta 2: Racha de Membresía (Fuego que disminuye con los días) + Cuenta */}
          <div className="flex flex-col justify-between gap-6 lg:col-span-7">
            <Card className="overflow-hidden">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle icon={Flame} tone="amber">
                    {t('home.membershipStreakTitle', { defaultValue: 'Racha de mi membresía' })}
                  </CardTitle>
                  {activeMembership && (
                    <Badge variant={streak.isActive ? 'green' : 'red'}>
                      {streak.isActive
                        ? t('status.paid', { defaultValue: 'Pagada · Activa' })
                        : t('status.expired', { defaultValue: 'Vencida' })}
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* Visualización del fuego dinámico */}
                <div className="flex flex-col items-center gap-4 rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-transparent p-5 sm:flex-row sm:justify-between">
                  <div className="flex items-center gap-4">
                    <div
                      className={[
                        'relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl transition-all duration-500',
                        streak.flameState === 'blazing'
                          ? 'bg-gradient-to-tr from-orange-600 via-amber-500 to-yellow-400 text-white shadow-lg shadow-orange-500/30'
                          : streak.flameState === 'steady'
                            ? 'bg-gradient-to-tr from-orange-500 to-amber-400 text-white shadow-md shadow-orange-500/20'
                            : streak.flameState === 'ember'
                              ? 'animate-pulse bg-gradient-to-tr from-red-600 to-orange-500 text-white shadow-md shadow-red-500/25'
                              : 'bg-gray-200 text-gray-400 dark:bg-gray-800 dark:text-gray-600',
                      ].join(' ')}
                    >
                      <Flame
                        className={[
                          'transition-transform duration-500',
                          streak.flameState === 'blazing'
                            ? 'h-9 w-9 scale-110 fill-current'
                            : streak.flameState === 'steady'
                              ? 'h-8 w-8 fill-current'
                              : streak.flameState === 'ember'
                                ? 'h-6 w-6 fill-current'
                                : 'h-7 w-7',
                        ].join(' ')}
                        aria-hidden="true"
                      />
                    </div>

                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        {streak.planName}
                      </p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                          {streak.daysRemaining}
                        </span>
                        <span className="text-sm font-medium text-gray-600 dark:text-gray-300">
                          {t('home.daysLeftLabel', {
                            defaultValue:
                              streak.daysRemaining === 1 ? 'día restante' : 'días restantes',
                          })}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {activeMembership
                          ? t('home.expiresOnDate', {
                              defaultValue: 'Vence el {{date}}',
                              date: new Date(activeMembership.endDate).toLocaleDateString(
                                i18n.language,
                              ),
                            })
                          : t('home.noPlanHint', {
                              defaultValue: 'Adquiere un plan para encender tu racha',
                            })}
                      </p>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={streak.flameState === 'ember' || !streak.isActive ? 'primary' : 'outline'}
                    rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => navigate('/my-membership')}
                  >
                    {streak.isActive
                      ? t('home.renewOrUpgrade', { defaultValue: 'Ver / renovar' })
                      : t('home.activatePlan', { defaultValue: 'Activar plan' })}
                  </Button>
                </div>

                {/* Barra de combustible de la racha */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-gray-600 dark:text-gray-300">
                      {streak.flameState === 'blazing' &&
                        t('home.flameBlazing', { defaultValue: 'Llama al máximo · ¡Sigue entrenando!' })}
                      {streak.flameState === 'steady' &&
                        t('home.flameSteady', { defaultValue: 'Llama encendida · Buen ritmo' })}
                      {streak.flameState === 'ember' &&
                        t('home.flameEmber', {
                          defaultValue: '¡Llama baja! Renueva pronto para no perder tu racha',
                        })}
                      {streak.flameState === 'extinguished' &&
                        t('home.flameOut', { defaultValue: 'Llama apagada · Renueva tu membresía' })}
                    </span>
                    <span className="font-semibold tabular-nums text-gray-700 dark:text-gray-200">
                      {streak.pctRemaining}%
                    </span>
                  </div>

                  <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100 p-0.5 dark:bg-gray-800">
                    <div
                      className={[
                        'h-full rounded-full transition-all duration-700',
                        streak.flameState === 'blazing'
                          ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-500'
                          : streak.flameState === 'steady'
                            ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                            : streak.flameState === 'ember'
                              ? 'bg-gradient-to-r from-red-500 to-orange-500'
                              : 'w-0 bg-gray-400',
                      ].join(' ')}
                      style={{ width: `${streak.pctRemaining}%` }}
                    />
                  </div>

                  {activeMembership && (
                    <div className="flex justify-between text-[11px] text-gray-500 dark:text-gray-400">
                      <span>
                        {t('home.startedOn', {
                          defaultValue: 'Inicio: {{date}}',
                          date: new Date(activeMembership.startDate).toLocaleDateString(
                            i18n.language,
                          ),
                        })}
                      </span>
                      <span>
                        {t('home.elapsedDays', {
                          defaultValue: '{{elapsed}} de {{total}} días transcurridos',
                          elapsed: streak.daysElapsed,
                          total: streak.totalDays,
                        })}
                      </span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Tarjeta resumen de cuenta y convenio */}
            <Card>
              <CardHeader>
                <CardTitle icon={Mail} tone="brand">
                  {t('home.accountCardTitle', { defaultValue: 'Mi cuenta' })}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-2">
                  <p className="font-medium text-gray-900 dark:text-gray-100">{user?.email}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {(user?.roles ?? ['User']).map((role) => (
                      <Badge key={role} variant="gray">
                        {role}
                      </Badge>
                    ))}
                    {hasAgreement && (
                      <Badge variant="green">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {personProfile?.universityAgreement ?? 'Convenio UniPutumayo'}
                        </span>
                      </Badge>
                    )}
                  </div>
                </div>

                {accessCode && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    PIN: <span className="font-mono text-sm">{accessCode}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Ficha de datos personales del socio */}
        <Card className="overflow-hidden">
          <div className="flex items-center gap-4 border-b border-gray-100 bg-gradient-to-r from-brand-50/80 via-rose-50/40 to-transparent px-6 py-5 dark:border-gray-800 dark:from-brand-950/40">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xl font-bold text-white shadow-sm">
              {initial}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-gray-900 dark:text-white">
                {fullName}
              </h2>
              <p className="truncate text-sm text-gray-500 dark:text-gray-400">{user?.email}</p>
            </div>
          </div>

          <CardContent className="pt-6">
            <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.firstName', { defaultValue: 'Nombre' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.firstName || '—'}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.lastName', { defaultValue: 'Apellido' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.firstLastName || '—'}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.document', { defaultValue: 'Documento' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.documentNumber || '—'}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.cellphone', { defaultValue: 'Celular' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.cellphone || '—'}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.gender', { defaultValue: 'Género' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.gender || '—'}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {t('home.address', { defaultValue: 'Dirección' })}
                </dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {personProfile?.address || '—'}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Modal Pantalla Completa del QR para escanear fácil en puerta */}
        <Modal
          variant="center"
          size="sm"
          open={qrZoomOpen}
          onClose={() => setQrZoomOpen(false)}
          title={t('home.digitalPass', { defaultValue: 'Pase de Acceso Digital' })}
          subtitle={fullName}
          footer={
            <div className="flex w-full gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  void myMembershipQuery.refetch().finally(() => {
                    window.setTimeout(() => window.print(), 100);
                  });
                }}
              >
                {t('users.printQr', { defaultValue: 'Imprimir' })}
              </Button>
              <Button className="flex-1" onClick={() => setQrZoomOpen(false)}>
                {t('ui.close')}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-center">
            {qrDataUrl && (
              <div className="mx-auto inline-block rounded-2xl border-2 border-gray-200 bg-white p-4">
                <img
                  src={qrDataUrl}
                  alt="Código QR ampliado"
                  className="h-64 w-64 object-contain"
                />
              </div>
            )}

            {accessCode && (
              <div className="rounded-xl bg-gray-50 p-3 dark:bg-gray-800/60">
                <p className="text-xs uppercase tracking-wider text-gray-500">
                  {t('access.codeLabel', { defaultValue: 'Código de acceso' })}
                </p>
                <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.28em] text-brand-600 dark:text-brand-400">
                  {accessCode}
                </p>
              </div>
            )}

            <div className="flex items-center justify-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {streak.planName} ·{' '}
                {t('home.daysLeftLabel', {
                  defaultValue: `${streak.daysRemaining} días restantes`,
                })}
              </span>
            </div>
          </div>
        </Modal>

        {/* Tarjeta que se imprime (solo visible en la vista previa de impresión) */}
        {typeof document !== 'undefined' &&
          createPortal(
            <div className="print-only" aria-hidden="true">
              <div className="mx-auto max-w-md rounded-2xl border-2 border-black p-6 text-center text-black">
                <p className="text-[11px] font-semibold uppercase tracking-[0.25em]">
                  Atleta x Gym
                </p>
                <h1 className="mt-1 text-xl font-extrabold uppercase tracking-wide">
                  Pase de Acceso
                </h1>

                <p className="mt-4 text-lg font-bold">{fullName}</p>
                <p className="text-sm">CC {personProfile?.documentNumber || '—'}</p>
                <p className="mt-1 text-sm font-semibold">{streak.planName}</p>

                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="Código QR de acceso"
                    className="mx-auto mt-4 h-56 w-56 object-contain"
                  />
                )}

                {accessCode && (
                  <div className="mt-3">
                    <p className="text-[10px] uppercase tracking-widest">Código de acceso</p>
                    <p className="font-mono text-2xl font-extrabold tracking-[0.3em]">
                      {accessCode}
                    </p>
                  </div>
                )}

                <div className="mt-4 rounded-xl border border-black px-4 py-3">
                  <p className="text-[10px] uppercase tracking-widest">Días restantes</p>
                  <p className="text-3xl font-extrabold">{streak.daysRemaining}</p>
                </div>

                <p className="mt-3 text-sm">
                  Válido hasta:{' '}
                  <span className="font-semibold">
                    {activeMembership?.endDate
                      ? new Date(activeMembership.endDate).toLocaleDateString(i18n.language)
                      : '—'}
                  </span>
                </p>
                <p className="mt-1 text-[10px]">
                  Generado el {new Date().toLocaleDateString(i18n.language)}
                </p>
                <p className="mt-3 text-[10px] leading-tight">
                  Este pase debe verificarse en recepción. El QR es personal e intransferible.
                </p>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </FadeIn>
  );
}

export default MemberHomePage;