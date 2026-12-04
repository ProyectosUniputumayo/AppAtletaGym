import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CircleUser,
  CreditCard,
  QrCode,
  RotateCcw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserMinus,
  UserRound,
  Users,
} from 'lucide-react';
import api, { getApiErrorMessage } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  PageHeader,
  StatCards,
  type StatItem,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Button,
  Table,
  type TableColumn,
  FadeIn,
} from '@/shared';

interface CountRow {
  id: number | string;
}

interface DashboardMembershipRow {
  id: string;
  startDate: string;
  endDate: string;
  amountPaid: number | string;
  paymentStatus: string;
  sessionsRemaining?: number | null;
  membershipPlan?: {
    id?: string;
    name?: string;
    price?: number | string;
  };
  person?: {
    id?: number;
    firstName?: string;
    firstLastName?: string;
    documentNumber?: string | null;
    accessCode?: string | null;
    cellphone?: string | null;
  };
  evaluation?: {
    effectiveStatus?: string;
    isUsableForAccess?: boolean;
    daysRemaining?: number;
  };
}

interface MonthlyBalancePoint {
  key: string;
  label: string;
  starts: number;
  expirations: number;
  net: number;
  revenue: number;
}

function getMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function getMonthShortLabel(date: Date, locale: string): string {
  const raw = date.toLocaleDateString(locale, { month: 'short' }).replace('.', '');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Panel de inicio: KPIs reales + balance de retención/fuga + acceso rápido. */
export function DashboardPage() {
  const { t, i18n } = useTranslation('gym');
  const { user, hasPermission } = useAuth();
  const navigate = useNavigate();

  const canManageUsers = hasPermission('users:*');

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<CountRow[]>('/users')).data,
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await api.get<CountRow[]>('/roles')).data,
  });

  const peopleQuery = useQuery({
    queryKey: ['people'],
    queryFn: async () => (await api.get<CountRow[]>('/people')).data,
    enabled: canManageUsers,
    retry: 0,
  });

  const membershipsQuery = useQuery({
    queryKey: ['dashboard-user-memberships'],
    queryFn: async () => {
      try {
        return (await api.get<DashboardMembershipRow[]>('/user-memberships/admin')).data;
      } catch {
        return (await api.get<DashboardMembershipRow[]>('/user-memberships')).data;
      }
    },
    enabled: canManageUsers,
    retry: 0,
  });

  const balance = useMemo(() => {
    const rows = membershipsQuery.data ?? [];
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    const latestByPerson = new Map<string, DashboardMembershipRow>();
    for (const m of rows) {
      const key = m.person?.id != null ? `p-${m.person.id}` : `m-${m.id}`;
      const prev = latestByPerson.get(key);
      if (!prev || new Date(m.endDate).getTime() > new Date(prev.endDate).getTime()) {
        latestByPerson.set(key, m);
      }
    }

    const latestMemberships = Array.from(latestByPerson.values());

    let activeCount = 0;
    let expiringSoonCount = 0;
    let lapsedCount = 0;

    for (const m of latestMemberships) {
      const isPaid = String(m.paymentStatus).toLowerCase() === 'paid';
      const endMs = new Date(m.endDate).getTime();
      const noSessions = m.sessionsRemaining != null && Number(m.sessionsRemaining) <= 0;

      if (isPaid && endMs > now && !noSessions) {
        activeCount += 1;
        if (endMs - now <= sevenDaysMs) {
          expiringSoonCount += 1;
        }
      } else {
        lapsedCount += 1;
      }
    }

    const trackedMembers = activeCount + lapsedCount;
    const retentionRate =
      trackedMembers > 0 ? Math.round((activeCount / trackedMembers) * 100) : 0;
    const churnRate = trackedMembers > 0 ? 100 - retentionRate : 0;

    const months: MonthlyBalancePoint[] = [];
    const cursor = new Date();
    cursor.setDate(1);
    cursor.setHours(0, 0, 0, 0);
    cursor.setMonth(cursor.getMonth() - 5);

    const monthMap = new Map<string, MonthlyBalancePoint>();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth() + i, 1);
      const key = getMonthKey(d);
      const point: MonthlyBalancePoint = {
        key,
        label: getMonthShortLabel(d, i18n.language),
        starts: 0,
        expirations: 0,
        net: 0,
        revenue: 0,
      };
      monthMap.set(key, point);
      months.push(point);
    }

    for (const m of rows) {
      const isPaid = String(m.paymentStatus).toLowerCase() === 'paid';
      const startDate = new Date(m.startDate);
      const endDate = new Date(m.endDate);
      const startKey = getMonthKey(startDate);
      const endKey = getMonthKey(endDate);

      if (isPaid && monthMap.has(startKey)) {
        const pt = monthMap.get(startKey)!;
        pt.starts += 1;
        pt.revenue += Number(m.amountPaid) || 0;
      }

      if (isPaid && endDate.getTime() <= now && monthMap.has(endKey)) {
        const pt = monthMap.get(endKey)!;
        pt.expirations += 1;
      }
    }

    for (const pt of months) {
      pt.net = pt.starts - pt.expirations;
    }

    const maxBarValue = Math.max(
      1,
      ...months.flatMap((m) => [m.starts, m.expirations]),
    );
    const maxRevenue = Math.max(1, ...months.map((m) => m.revenue));

    const atRiskList = latestMemberships
      .map((m) => {
        const isPaid = String(m.paymentStatus).toLowerCase() === 'paid';
        const endMs = new Date(m.endDate).getTime();
        const daysDiff = Math.ceil((endMs - now) / (1000 * 60 * 60 * 24));
        return { row: m, isPaid, daysDiff };
      })
      .filter(({ isPaid, daysDiff }) => !isPaid || daysDiff <= 7)
      .sort((a, b) => a.daysDiff - b.daysDiff)
      .slice(0, 8)
      .map((x) => x.row);

    return {
      activeCount,
      expiringSoonCount,
      lapsedCount,
      retentionRate,
      churnRate,
      months,
      maxBarValue,
      maxRevenue,
      atRiskList,
    };
  }, [membershipsQuery.data, i18n.language]);

  const topStats: StatItem[] = [
    {
      label: t('dashboard.users'),
      value: usersQuery.data?.length ?? '—',
      icon: Users,
      hint: usersQuery.isError
        ? getApiErrorMessage(usersQuery.error, t('dashboard.unavailable'))
        : t('dashboard.usersHint'),
    },
    {
      label: t('dashboard.roles'),
      value: rolesQuery.data?.length ?? '—',
      icon: ShieldCheck,
      hint: rolesQuery.isError
        ? getApiErrorMessage(rolesQuery.error, t('dashboard.unavailable'))
        : t('dashboard.rolesHint'),
    },
    {
      label: t('dashboard.people'),
      value: peopleQuery.data?.length ?? '—',
      icon: UserRound,
      hint: peopleQuery.isError
        ? t('dashboard.adminRequired')
        : t('dashboard.peopleHint'),
    },
  ];

  const retentionStats: StatItem[] = [
    {
      label: t('dashboard.activeMembers', { defaultValue: 'Socios activos' }),
      value: membershipsQuery.isError ? '—' : balance.activeCount,
      icon: TrendingUp,
      iconClassName:
        'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300',
      hint: t('dashboard.retentionHint', {
        defaultValue: 'Retención: {{rate}}%',
        rate: balance.retentionRate,
      }),
    },
    {
      label: t('dashboard.expiringSoon', { defaultValue: 'Por vencer (7 días)' }),
      value: membershipsQuery.isError ? '—' : balance.expiringSoonCount,
      icon: AlertTriangle,
      iconClassName: 'bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-300',
      hint: t('dashboard.expiringHint', { defaultValue: 'Prioridad para renovar' }),
    },
    {
      label: t('dashboard.lapsedMembers', { defaultValue: 'Vencidos / sin renovar' }),
      value: membershipsQuery.isError ? '—' : balance.lapsedCount,
      icon: UserMinus,
      iconClassName: 'bg-red-100 text-red-600 dark:bg-red-900/50 dark:text-red-300',
      hint: t('dashboard.churnHint', {
        defaultValue: 'Fuga actual: {{rate}}%',
        rate: balance.churnRate,
      }),
    },
  ];

  const atRiskColumns: TableColumn<DashboardMembershipRow>[] = [
    {
      key: 'member',
      label: t('membership.colMember', { defaultValue: 'Socio' }),
      render: (m) => (
        <div>
          <p className="font-medium text-gray-900 dark:text-gray-100">
            {m.person
              ? `${m.person.firstName ?? ''} ${m.person.firstLastName ?? ''}`.trim() || '—'
              : '—'}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {m.person?.documentNumber ? `CC ${m.person.documentNumber}` : ''}
            {m.person?.cellphone ? ` · ${m.person.cellphone}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'plan',
      label: t('membership.colPlan'),
      render: (m) => m.membershipPlan?.name ?? '—',
    },
    {
      key: 'endDate',
      label: t('membership.colEnd'),
      render: (m) => new Date(m.endDate).toLocaleDateString(i18n.language),
    },
    {
      key: 'situation',
      label: t('membership.colStatus'),
      render: (m) => {
        const diff = Math.ceil(
          (new Date(m.endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
        );
        if (diff > 0) {
          return (
            <Badge variant="amber">
              {t('dashboard.dueInDays', {
                defaultValue: 'Vence en {{days}} d',
                days: diff,
              })}
            </Badge>
          );
        }
        return (
          <Badge variant="red">
            {t('dashboard.expiredDaysAgo', {
              defaultValue: 'Vencida hace {{days}} d',
              days: Math.abs(diff),
            })}
          </Badge>
        );
      },
    },
  ];

  return (
    <FadeIn>
      <div className="space-y-6">
        <PageHeader
          title={t('dashboard.title')}
          subtitle={t('dashboard.subtitle')}
          actions={
            canManageUsers && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => navigate('/access')}
                >
                  {t('nav.access', { defaultValue: 'Control de Acceso' })}
                </Button>
                <Button
                  variant="outline"
                  leftIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => navigate('/my-membership')}
                >
                  {t('nav.membership')}
                </Button>
                <Button
                  leftIcon={<Users className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => navigate('/users')}
                >
                  {t('dashboard.manageUsers')}
                </Button>
              </div>
            )
          }
        />

        <StatCards
          items={topStats}
          columns={3}
          loading={usersQuery.isLoading && rolesQuery.isLoading}
        />

        {canManageUsers && (
          <>
            <StatCards
              items={retentionStats}
              columns={3}
              loading={membershipsQuery.isLoading}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle icon={TrendingUp} tone="emerald">
                      {t('dashboard.balanceChartTitle', {
                        defaultValue: 'Balance mensual: altas/renovaciones vs. vencimientos',
                      })}
                    </CardTitle>
                    <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                        {t('dashboard.legendStarts', { defaultValue: 'Altas / renovaciones' })}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-red-500" />
                        {t('dashboard.legendExpirations', { defaultValue: 'Vencimientos' })}
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {membershipsQuery.isLoading ? (
                    <div className="h-56 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800/60" />
                  ) : membershipsQuery.isError ? (
                    <div className="flex flex-col items-start gap-3 py-6">
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        {getApiErrorMessage(
                          membershipsQuery.error,
                          t('dashboard.balanceUnavailable', {
                            defaultValue: 'No se pudo cargar el historial de membresías.',
                          }),
                        )}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void membershipsQuery.refetch()}
                      >
                        {t('ui.retry')}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid h-52 grid-cols-6 items-end gap-3 pt-4">
                        {balance.months.map((pt) => {
                          const startPct = Math.round((pt.starts / balance.maxBarValue) * 100);
                          const expPct = Math.round((pt.expirations / balance.maxBarValue) * 100);

                          return (
                            <div
                              key={pt.key}
                              className="flex h-full flex-col items-center justify-end gap-2"
                            >
                              <div className="flex h-36 w-full items-end justify-center gap-1.5">
                                <div className="flex h-full w-4 flex-col items-center justify-end">
                                  <span className="mb-1 text-[10px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                    {pt.starts}
                                  </span>
                                  <div
                                    className="w-full rounded-t-md bg-emerald-500 transition-all"
                                    style={{
                                      height: `${Math.max(startPct, pt.starts > 0 ? 8 : 2)}%`,
                                    }}
                                    title={`${pt.label} - Altas/renovaciones: ${pt.starts}`}
                                  />
                                </div>
                                <div className="flex h-full w-4 flex-col items-center justify-end">
                                  <span className="mb-1 text-[10px] font-semibold tabular-nums text-red-700 dark:text-red-300">
                                    {pt.expirations}
                                  </span>
                                  <div
                                    className="w-full rounded-t-md bg-red-500 transition-all"
                                    style={{
                                      height: `${Math.max(expPct, pt.expirations > 0 ? 8 : 2)}%`,
                                    }}
                                    title={`${pt.label} - Vencimientos: ${pt.expirations}`}
                                  />
                                </div>
                              </div>

                              <div className="text-center">
                                <p className="text-xs font-medium text-gray-700 dark:text-gray-300">
                                  {pt.label}
                                </p>
                                <p
                                  className={[
                                    'text-[11px] font-semibold tabular-nums',
                                    pt.net >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400',
                                  ].join(' ')}
                                >
                                  {pt.net >= 0 ? `+${pt.net}` : pt.net}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {t('dashboard.netBalanceNote', {
                          defaultValue:
                            'El valor bajo cada mes indica el balance neto (altas/renovaciones menos membresías vencidas).',
                        })}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle icon={TrendingDown} tone="amber">
                    {t('dashboard.revenueAndRetentionTitle', {
                      defaultValue: 'Recaudo mensual y retención',
                    })}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="space-y-2.5">
                    {balance.months.map((pt) => {
                      const widthPct = Math.round((pt.revenue / balance.maxRevenue) * 100);
                      return (
                        <div key={pt.key} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-gray-700 dark:text-gray-300">
                              {pt.label}
                            </span>
                            <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                              ${pt.revenue.toLocaleString(i18n.language)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-brand-500 transition-all"
                              style={{
                                width: `${Math.max(widthPct, pt.revenue > 0 ? 6 : 0)}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-gray-800 dark:bg-gray-800/40">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {t('dashboard.retentionLabel', {
                          defaultValue: 'Vigentes {{rate}}%',
                          rate: balance.retentionRate,
                        })}
                      </span>
                      <span className="text-red-700 dark:text-red-300">
                        {t('dashboard.churnLabel', {
                          defaultValue: 'Sin renovar {{rate}}%',
                          rate: balance.churnRate,
                        })}
                      </span>
                    </div>
                    <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-red-200 dark:bg-red-950/60">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${balance.retentionRate}%` }}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle icon={AlertTriangle} tone="red">
                    {t('dashboard.atRiskTitle', {
                      defaultValue: 'Socios por vencer o vencidos sin renovar',
                    })}
                  </CardTitle>
                  <Button
                    size="sm"
                    variant="outline"
                    rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => navigate('/my-membership')}
                  >
                    {t('dashboard.viewAllMemberships', { defaultValue: 'Ver todas' })}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <Table<DashboardMembershipRow>
                  columns={atRiskColumns}
                  rows={balance.atRiskList}
                  rowKey={(r) => r.id}
                  loading={membershipsQuery.isLoading}
                  emptyIcon={ShieldCheck}
                  emptyTitle={t('dashboard.noAtRiskTitle', {
                    defaultValue: 'Sin socios por vencer o vencidos',
                  })}
                  emptyDescription={t('dashboard.noAtRiskDesc', {
                    defaultValue: 'Todos los socios registrados tienen membresía activa.',
                  })}
                />
              </CardContent>
            </Card>
          </>
        )}

        <Card>
          <CardHeader>
            <CardTitle icon={CircleUser} tone="emerald">
              {t('dashboard.yourAccount')}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t('dashboard.activeSession')}
              </p>
              <p className="truncate font-medium text-gray-900 dark:text-gray-100">
                {user?.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(user?.roles ?? []).map((role) => (
                  <Badge
                    key={role}
                    variant={role.toLowerCase().includes('admin') ? 'purple' : 'gray'}
                  >
                    {role}
                  </Badge>
                ))}
              </div>
            </div>
            {canManageUsers && (
              <Button
                variant="outline"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => navigate('/users')}
              >
                {t('dashboard.goUsers')}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    </FadeIn>
  );
}

export default DashboardPage;