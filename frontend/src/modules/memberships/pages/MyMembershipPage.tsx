import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  History,
  Pencil,
  Plus,
  QrCode,
  Search,
  Sparkles,
  UserPlus,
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
  Select,
  Textarea,
  Modal,
  EmptyState,
  FadeIn,
  Table,
  type TableColumn,
  SkeletonTable,
  StatCards,
  type StatItem,
} from '@/shared';
import { PlanCard, type Plan } from '../components/PlanCard';
import { MembershipHero, type Membership } from '../components/MembershipHero';

interface AdminMembershipRow extends Membership {
  person?: {
    id: number;
    firstName: string;
    firstLastName: string;
    documentNumber?: string | null;
    accessCode?: string | null;
  };
  evaluation?: {
    effectiveStatus: string;
    isUsableForAccess: boolean;
    daysRemaining?: number;
    reason?: string;
  };
}

interface PlanFormState {
  name: string;
  description: string;
  price: string;
  planType: 'time' | 'sessions';
  durationDays: string;
  sessions: string;
  isActive: boolean;
}

const EMPTY_PLAN_FORM: PlanFormState = {
  name: '',
  description: '',
  price: '',
  planType: 'time',
  durationDays: '30',
  sessions: '',
  isActive: true,
};

interface ManualCheckoutFormState {
  membershipPlanId: string;
  documentNumber: string;
  firstName: string;
  firstLastName: string;
  email: string;
  cellphone: string;
  isStudentDiscount: boolean;
}

const EMPTY_MANUAL_FORM: ManualCheckoutFormState = {
  membershipPlanId: '',
  documentNumber: '',
  firstName: '',
  firstLastName: '',
  email: '',
  cellphone: '',
  isStudentDiscount: false,
};

interface ManualReceiptState {
  memberName: string;
  documentNumber: string;
  planName: string;
  amountPaid: number;
  endDate?: string;
  accessCode?: string;
  qrDataUrl?: string;
}

const statusVariant = (status: string) => {
  switch (status.toLowerCase()) {
    case 'paid':
    case 'active':
      return 'green' as const;
    case 'pending':
    case 'pending_payment':
    case 'expiring_soon':
      return 'amber' as const;
    case 'rejected':
    case 'expired':
    case 'exhausted':
      return 'red' as const;
    default:
      return 'gray' as const;
  }
};

export function MyMembershipPage() {
  const { t, i18n } = useTranslation('gym');
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const isStaff = Boolean(
    user?.roles?.some((r) => {
      const lower = r.toLowerCase();
      return lower === 'admin' || lower === 'superadmin';
    }),
  );

  // ---------------- Estado vista Socio ----------------
  const [selectedPlanId, setSelectedPlanId] = useState('');

  const historyQuery = useQuery({
    queryKey: ['my-membership-history'],
    queryFn: async () => (await api.get<Membership[]>('/user-memberships/me/history')).data,
    enabled: !isStaff,
    retry: 0,
  });

  const plansQuery = useQuery({
    queryKey: ['membership-plans'],
    queryFn: async () => (await api.get<Plan[]>('/membership-plans')).data,
  });

  const checkoutMutation = useMutation({
    mutationFn: async (planId: string) =>
      (
        await api.post('/user-memberships/checkout', {
          membershipPlanId: planId,
          paymentType: 'wompi',
        })
      ).data,
    onSuccess: (data: any) => {
      if (data?.wompiData) {
        const w = data.wompiData;
        const url =
          `https://checkout.wompi.co/p/?public-key=${w.publicKey}` +
          `&currency=${w.currency}` +
          `&amount-in-cents=${w.amountInCents}` +
          `&reference=${encodeURIComponent(w.reference)}` +
          `&signature:integrity=${w.signature}` +
          `&redirect-url=${encodeURIComponent(w.redirectUrl)}`;
        window.location.href = url;
        return;
      }
      toast.success(data?.message ?? t('membership.purchaseRegistered'));
      void queryClient.invalidateQueries({ queryKey: ['my-membership'] });
      void queryClient.invalidateQueries({ queryKey: ['my-membership-history'] });
    },
    onError: (e) => toast.error(getApiErrorMessage(e, t('membership.purchaseError'))),
  });

  // ---------------- Estado vista Admin / SuperAdmin ----------------
  const [activeTab, setActiveTab] = useState<'plans' | 'memberships'>('plans');
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [planForm, setPlanForm] = useState<PlanFormState>(EMPTY_PLAN_FORM);
  const [planError, setPlanError] = useState<string | null>(null);

  const [adminFilter, setAdminFilter] = useState<string>('all');
  const [adminSearch, setAdminSearch] = useState('');
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState<ManualCheckoutFormState>(EMPTY_MANUAL_FORM);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualReceipt, setManualReceipt] = useState<ManualReceiptState | null>(null);

  const adminMembershipsQuery = useQuery({
    queryKey: ['admin-user-memberships', adminFilter, adminSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (adminFilter && adminFilter !== 'all') params.set('filter', adminFilter);
      if (adminSearch.trim()) params.set('search', adminSearch.trim());
      const qs = params.toString();
      const suffix = qs ? `?${qs}` : '';
      try {
        return (await api.get<AdminMembershipRow[]>(`/user-memberships/admin${suffix}`)).data;
      } catch {
        return (await api.get<AdminMembershipRow[]>(`/user-memberships${suffix}`)).data;
      }
    },
    enabled: isStaff,
    retry: 0,
  });

  useEffect(() => {
    if (editingPlan) {
      setPlanForm({
        name: editingPlan.name ?? '',
        description: editingPlan.description ?? '',
        price: String(editingPlan.price ?? ''),
        planType: editingPlan.planType === 'sessions' ? 'sessions' : 'time',
        durationDays: String(editingPlan.durationDays ?? 30),
        sessions: editingPlan.sessions != null ? String(editingPlan.sessions) : '',
        isActive: Boolean(editingPlan.isActive),
      });
    } else {
      setPlanForm(EMPTY_PLAN_FORM);
    }
    setPlanError(null);
  }, [editingPlan, planModalOpen]);

  const savePlanMutation = useMutation({
    mutationFn: async () => {
      const priceNum = Number(planForm.price);
      const durationNum = Number(planForm.durationDays);
      const sessionsNum =
        planForm.planType === 'sessions' && planForm.sessions.trim() !== ''
          ? Number(planForm.sessions)
          : null;

      const payload = {
        name: planForm.name.trim(),
        description: planForm.description.trim(),
        price: priceNum,
        planType: planForm.planType,
        durationDays: durationNum,
        sessions: sessionsNum,
        isActive: planForm.isActive,
      };

      if (editingPlan) {
        return (await api.patch(`/membership-plans/${editingPlan.id}`, payload)).data;
      }
      return (await api.post('/membership-plans', payload)).data;
    },
    onSuccess: () => {
      toast.success(
        editingPlan
          ? t('membership.planUpdated', { defaultValue: 'Plan actualizado correctamente' })
          : t('membership.planCreated', { defaultValue: 'Plan creado correctamente' }),
      );
      void queryClient.invalidateQueries({ queryKey: ['membership-plans'] });
      setPlanModalOpen(false);
      setEditingPlan(null);
    },
    onError: (e) =>
      setPlanError(
        getApiErrorMessage(
          e,
          t('membership.planSaveError', { defaultValue: 'No se pudo guardar el plan' }),
        ),
      ),
  });

  const togglePlanActiveMutation = useMutation({
    mutationFn: async (plan: Plan) =>
      (await api.patch(`/membership-plans/${plan.id}`, { isActive: !plan.isActive })).data,
    onSuccess: () => {
      toast.success(
        t('membership.planStatusUpdated', { defaultValue: 'Estado del plan actualizado' }),
      );
      void queryClient.invalidateQueries({ queryKey: ['membership-plans'] });
    },
    onError: (e) =>
      toast.error(
        getApiErrorMessage(
          e,
          t('membership.planSaveError', { defaultValue: 'No se pudo actualizar el plan' }),
        ),
      ),
  });

  const manualCheckoutMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        membershipPlanId: manualForm.membershipPlanId,
        paymentType: 'manual',
        documentNumber: manualForm.documentNumber.trim(),
        isStudentDiscount: manualForm.isStudentDiscount,
      };
      if (manualForm.firstName.trim()) payload.firstName = manualForm.firstName.trim();
      if (manualForm.firstLastName.trim()) payload.firstLastName = manualForm.firstLastName.trim();
      if (manualForm.email.trim()) payload.email = manualForm.email.trim();
      if (manualForm.cellphone.trim()) payload.cellphone = manualForm.cellphone.trim();

      return (await api.post('/user-memberships/checkout', payload)).data;
    },
    onSuccess: async (res: any) => {
      const membership = res?.membership ?? res;
      const person = res?.person ?? membership?.person;
      const personId = person?.id ?? res?.personId;
      let accessCode: string | undefined = res?.accessCode ?? person?.accessCode;
      let qrDataUrl: string | undefined = res?.qrDataUrl;

      if (personId && (!accessCode || !qrDataUrl)) {
        try {
          const card = (
            await api.get<{ accessCode?: string; qrDataUrl?: string }>(
              `/people/${personId}/card`,
            )
          ).data;
          accessCode = accessCode ?? card.accessCode;
          qrDataUrl = qrDataUrl ?? card.qrDataUrl;
        } catch {
          // Si falla la carga de tarjeta, igual mostramos el comprobante con lo disponible
        }
      }

      const selectedPlan = plans.find((p) => p.id === manualForm.membershipPlanId);
      const memberName =
        person && (person.firstName || person.firstLastName)
          ? `${person.firstName ?? ''} ${person.firstLastName ?? ''}`.trim()
          : `${manualForm.firstName} ${manualForm.firstLastName}`.trim() ||
            `CC ${manualForm.documentNumber.trim()}`;

      toast.success(
        res?.message ??
          t('membership.manualSuccess', { defaultValue: 'Membresía manual registrada' }),
      );
      void queryClient.invalidateQueries({ queryKey: ['admin-user-memberships'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-user-memberships'] });

      setManualModalOpen(false);
      setManualReceipt({
        memberName,
        documentNumber: manualForm.documentNumber.trim(),
        planName: membership?.membershipPlan?.name ?? selectedPlan?.name ?? '—',
        amountPaid: Number(membership?.amountPaid ?? selectedPlan?.price ?? 0),
        endDate: membership?.endDate,
        accessCode,
        qrDataUrl,
      });
      setManualForm(EMPTY_MANUAL_FORM);
      setManualError(null);
    },
    onError: (e) =>
      setManualError(
        getApiErrorMessage(
          e,
          t('membership.manualError', { defaultValue: 'No se pudo registrar la membresía' }),
        ),
      ),
  });

  function handlePlanSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPlanError(null);
    const priceNum = Number(planForm.price);
    const durationNum = Number(planForm.durationDays);

    if (!planForm.name.trim()) {
      setPlanError(t('membership.errPlanName', { defaultValue: 'El nombre del plan es obligatorio' }));
      return;
    }
    if (Number.isNaN(priceNum) || priceNum < 0) {
      setPlanError(t('membership.errPlanPrice', { defaultValue: 'Ingresa un precio válido' }));
      return;
    }
    if (Number.isNaN(durationNum) || durationNum < 1) {
      setPlanError(
        t('membership.errPlanDuration', { defaultValue: 'La duración en días debe ser al menos 1' }),
      );
      return;
    }
    if (planForm.planType === 'sessions') {
      const sess = Number(planForm.sessions);
      if (!planForm.sessions.trim() || Number.isNaN(sess) || sess < 1) {
        setPlanError(
          t('membership.errPlanSessions', {
            defaultValue: 'Indica el número de sesiones para planes por sesiones',
          }),
        );
        return;
      }
    }
    savePlanMutation.mutate();
  }

  function handleManualSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setManualError(null);
    if (!manualForm.membershipPlanId) {
      setManualError(t('membership.errSelectPlan', { defaultValue: 'Selecciona un plan' }));
      return;
    }
    if (!manualForm.documentNumber.trim()) {
      setManualError(
        t('membership.errDocument', { defaultValue: 'La cédula del cliente es obligatoria' }),
      );
      return;
    }
    manualCheckoutMutation.mutate();
  }

  const plans = plansQuery.data ?? [];

  // ---------------- Render para Admin / SuperAdmin ----------------
  if (isStaff) {
    const activePlansCount = plans.filter((p) => p.isActive).length;
    const adminRows = adminMembershipsQuery.data ?? [];
    const usableCount = adminRows.filter((r) => r.evaluation?.isUsableForAccess).length;

    const adminStats: StatItem[] = [
      {
        label: t('membership.statTotalPlans', { defaultValue: 'Planes creados' }),
        value: plans.length,
        icon: Sparkles,
      },
      {
        label: t('membership.statActivePlans', { defaultValue: 'Planes activos' }),
        value: activePlansCount,
        icon: CreditCard,
        iconClassName:
          'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300',
      },
      {
        label: t('membership.statUsableMemberships', { defaultValue: 'Membresías vigentes' }),
        value: adminMembershipsQuery.isError ? '—' : usableCount,
        icon: History,
        iconClassName: 'bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-300',
      },
    ];

    const planColumns: TableColumn<Plan>[] = [
      {
        key: 'name',
        label: t('membership.colPlan'),
        render: (p) => (
          <div>
            <p className="font-semibold text-gray-900 dark:text-gray-100">{p.name}</p>
            {p.description && (
              <p className="line-clamp-1 text-xs text-gray-500 dark:text-gray-400">
                {p.description}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'price',
        label: t('membership.colAmount'),
        render: (p) => (
          <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
            ${Number(p.price).toLocaleString(i18n.language)}
          </span>
        ),
      },
      {
        key: 'duration',
        label: t('membership.colDuration', { defaultValue: 'Vigencia / Sesiones' }),
        render: (p) =>
          p.planType === 'sessions'
            ? `${t('plan.sessions', { count: p.sessions ?? 0 })} · ${t('plan.days', { count: p.durationDays })}`
            : t('plan.days', { count: p.durationDays }),
      },
      {
        key: 'status',
        label: t('membership.colStatus'),
        render: (p) => (
          <Badge variant={p.isActive ? 'green' : 'gray'}>
            {p.isActive ? t('users.statusActive') : t('users.statusInactive')}
          </Badge>
        ),
      },
      {
        key: 'actions',
        label: t('membership.colActions', { defaultValue: 'Acciones' }),
        className: 'text-right',
        headerClassName: 'text-right',
        render: (p) => (
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                setEditingPlan(p);
                setPlanModalOpen(true);
              }}
            >
              {t('ui.edit', { defaultValue: 'Editar' })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={togglePlanActiveMutation.isPending}
              onClick={() => togglePlanActiveMutation.mutate(p)}
            >
              {p.isActive
                ? t('membership.deactivate', { defaultValue: 'Desactivar' })
                : t('membership.activate', { defaultValue: 'Activar' })}
            </Button>
          </div>
        ),
      },
    ];

    const membershipColumns: TableColumn<AdminMembershipRow>[] = [
      {
        key: 'member',
        label: t('membership.colMember', { defaultValue: 'Cliente' }),
        render: (m) => (
          <div>
            <p className="font-medium text-gray-900 dark:text-gray-100">
              {m.person
                ? `${m.person.firstName ?? ''} ${m.person.firstLastName ?? ''}`.trim() || '—'
                : '—'}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {m.person?.documentNumber ? `CC ${m.person.documentNumber}` : ''}
              {m.person?.accessCode ? ` · Cód ${m.person.accessCode}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'plan',
        label: t('membership.colPlan'),
        render: (m) => (
          <span className="font-medium text-gray-900 dark:text-gray-100">
            {m.membershipPlan?.name ?? '—'}
          </span>
        ),
      },
      {
        key: 'end',
        label: t('membership.colEnd'),
        render: (m) => new Date(m.endDate).toLocaleDateString(i18n.language),
      },
      {
        key: 'status',
        label: t('membership.colStatus'),
        render: (m) => {
          const eff = m.evaluation?.effectiveStatus ?? m.paymentStatus;
          return (
            <Badge variant={statusVariant(eff)}>
              {t(`status.${eff}`, { defaultValue: eff })}
            </Badge>
          );
        },
      },
      {
        key: 'amount',
        label: t('membership.colAmount'),
        className: 'text-right',
        headerClassName: 'text-right',
        render: (m) => `$${Number(m.amountPaid).toLocaleString(i18n.language)}`,
      },
    ];

    return (
      <FadeIn>
        <div className="space-y-6">
          <PageHeader
            title={t('membership.adminTitle', { defaultValue: 'Gestión de Membresías' })}
            subtitle={t('membership.adminSubtitle', {
              defaultValue: 'Crea o edita planes y registra pagos manuales en recepción',
            })}
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setManualError(null);
                    setManualForm(EMPTY_MANUAL_FORM);
                    setManualModalOpen(true);
                  }}
                >
                  {t('membership.manualCheckoutBtn', { defaultValue: 'Pago manual' })}
                </Button>
                <Button
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setEditingPlan(null);
                    setPlanModalOpen(true);
                  }}
                >
                  {t('membership.newPlanBtn', { defaultValue: 'Nuevo plan' })}
                </Button>
              </div>
            }
          />

          <StatCards items={adminStats} columns={3} loading={plansQuery.isLoading} />

          <div className="flex gap-2 border-b border-gray-200 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={[
                'border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                activeTab === 'plans'
                  ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200',
              ].join(' ')}
            >
              {t('membership.tabPlans', { defaultValue: 'Planes de membresía' })}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('memberships')}
              className={[
                'border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                activeTab === 'memberships'
                  ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200',
              ].join(' ')}
            >
              {t('membership.tabMemberships', { defaultValue: 'Membresías de socios' })}
            </button>
          </div>

          {activeTab === 'plans' ? (
            <Card>
              <CardHeader>
                <CardTitle icon={CreditCard} tone="brand">
                  {t('membership.plansCatalogTitle', { defaultValue: 'Catálogo de planes' })}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table<Plan>
                  columns={planColumns}
                  rows={plans}
                  rowKey={(p) => p.id}
                  loading={plansQuery.isLoading}
                  error={
                    plansQuery.isError
                      ? getApiErrorMessage(
                          plansQuery.error,
                          t('membership.plansLoadError', {
                            defaultValue: 'No se pudieron cargar los planes',
                          }),
                        )
                      : null
                  }
                  onRetry={() => void plansQuery.refetch()}
                  emptyIcon={CreditCard}
                  emptyTitle={t('membership.noPlans', { defaultValue: 'No hay planes creados' })}
                  emptyDescription={t('membership.noPlansDesc', {
                    defaultValue: 'Crea el primer plan de membresía para habilitar compras y cobros.',
                  })}
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle icon={History} tone="amber">
                  {t('membership.allMembershipsTitle', { defaultValue: 'Membresías registradas' })}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <div className="flex-1">
                    <Input
                      placeholder={t('membership.searchMember', {
                        defaultValue: 'Buscar por nombre, cédula o plan...',
                      })}
                      icon={<Search className="h-4 w-4" aria-hidden="true" />}
                      value={adminSearch}
                      onChange={(e) => setAdminSearch(e.target.value)}
                    />
                  </div>
                  <div className="w-full sm:w-52">
                    <Select
                      value={adminFilter}
                      onChange={(e) => setAdminFilter(e.target.value)}
                      aria-label={t('membership.filterStatus', { defaultValue: 'Filtrar estado' })}
                    >
                      <option value="all">{t('membership.filterAll', { defaultValue: 'Todos' })}</option>
                      <option value="active">
                        {t('membership.filterActive', { defaultValue: 'Activos' })}
                      </option>
                      <option value="expiring">
                        {t('membership.filterExpiring', { defaultValue: 'Por vencer' })}
                      </option>
                      <option value="expired">
                        {t('membership.filterExpired', { defaultValue: 'Vencidos' })}
                      </option>
                      <option value="exhausted">
                        {t('membership.filterExhausted', { defaultValue: 'Sin sesiones' })}
                      </option>
                      <option value="pending">
                        {t('membership.filterPending', { defaultValue: 'Pendientes' })}
                      </option>
                    </Select>
                  </div>
                </div>

                <Table<AdminMembershipRow>
                  columns={membershipColumns}
                  rows={adminRows}
                  rowKey={(m) => m.id}
                  loading={adminMembershipsQuery.isLoading}
                  error={
                    adminMembershipsQuery.isError
                      ? getApiErrorMessage(
                          adminMembershipsQuery.error,
                          t('membership.historyError'),
                        )
                      : null
                  }
                  onRetry={() => void adminMembershipsQuery.refetch()}
                  emptyIcon={History}
                  emptyTitle={t('membership.noHistory')}
                  emptyDescription={t('membership.noHistoryDesc')}
                />
              </CardContent>
            </Card>
          )}

          {/* Modal Crear / Editar Plan */}
          <Modal
            open={planModalOpen}
            onClose={() => {
              setPlanModalOpen(false);
              setEditingPlan(null);
            }}
            title={
              editingPlan
                ? t('membership.editPlanTitle', { defaultValue: 'Editar plan de membresía' })
                : t('membership.createPlanTitle', { defaultValue: 'Crear plan de membresía' })
            }
            subtitle={t('membership.planModalSubtitle', {
              defaultValue: 'Define precio, modalidad, duración y disponibilidad del plan',
            })}
            footer={
              <>
                <Button
                  variant="outline"
                  disabled={savePlanMutation.isPending}
                  onClick={() => {
                    setPlanModalOpen(false);
                    setEditingPlan(null);
                  }}
                >
                  {t('ui.cancel')}
                </Button>
                <Button
                  type="submit"
                  form="plan-form"
                  isLoading={savePlanMutation.isPending}
                >
                  {t('ui.save')}
                </Button>
              </>
            }
          >
            <form id="plan-form" onSubmit={handlePlanSubmit} className="space-y-4">
              <Input
                label={t('membership.planName', { defaultValue: 'Nombre del plan' })}
                required
                placeholder="Ej. Mensualidad General"
                value={planForm.name}
                onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
              />

              <Textarea
                label={t('membership.planDescription', { defaultValue: 'Descripción' })}
                placeholder="Acceso completo a sala de pesas y máquinas..."
                value={planForm.description}
                onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label={t('membership.planPrice', { defaultValue: 'Precio (COP)' })}
                  type="number"
                  min={0}
                  step="any"
                  required
                  placeholder="75000"
                  value={planForm.price}
                  onChange={(e) => setPlanForm((f) => ({ ...f, price: e.target.value }))}
                />

                <Select
                  label={t('membership.planType', { defaultValue: 'Tipo de plan' })}
                  value={planForm.planType}
                  onChange={(e) =>
                    setPlanForm((f) => ({
                      ...f,
                      planType: e.target.value === 'sessions' ? 'sessions' : 'time',
                    }))
                  }
                >
                  <option value="time">
                    {t('membership.typeTime', { defaultValue: 'Por tiempo (días)' })}
                  </option>
                  <option value="sessions">
                    {t('membership.typeSessions', { defaultValue: 'Por sesiones' })}
                  </option>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label={t('membership.planDurationDays', { defaultValue: 'Duración (días)' })}
                  type="number"
                  min={1}
                  required
                  value={planForm.durationDays}
                  onChange={(e) => setPlanForm((f) => ({ ...f, durationDays: e.target.value }))}
                />

                {planForm.planType === 'sessions' && (
                  <Input
                    label={t('membership.planSessions', { defaultValue: 'Cantidad de sesiones' })}
                    type="number"
                    min={1}
                    required
                    placeholder="12"
                    value={planForm.sessions}
                    onChange={(e) => setPlanForm((f) => ({ ...f, sessions: e.target.value }))}
                  />
                )}
              </div>

              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={planForm.isActive}
                  onChange={(e) => setPlanForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                {t('membership.planActiveLabel', {
                  defaultValue: 'Plan activo y disponible para venta',
                })}
              </label>

              {planError && (
                <p className="text-sm text-red-600 dark:text-red-400">{planError}</p>
              )}
            </form>
          </Modal>

          {/* Modal Pago Manual en Recepción */}
          <Modal
            open={manualModalOpen}
            onClose={() => setManualModalOpen(false)}
            title={t('membership.manualModalTitle', {
              defaultValue: 'Registrar membresía manual',
            })}
            subtitle={t('membership.manualModalSubtitle', {
              defaultValue:
                'Registra un pago en efectivo/transferencia. Si la cédula es nueva, completa nombre y apellido para crear el cliente.',
            })}
            footer={
              <>
                <Button
                  variant="outline"
                  disabled={manualCheckoutMutation.isPending}
                  onClick={() => setManualModalOpen(false)}
                >
                  {t('ui.cancel')}
                </Button>
                <Button
                  type="submit"
                  form="manual-checkout-form"
                  isLoading={manualCheckoutMutation.isPending}
                >
                  {t('ui.save')}
                </Button>
              </>
            }
          >
            <form id="manual-checkout-form" onSubmit={handleManualSubmit} className="space-y-4">
              <Select
                label={t('membership.colPlan')}
                required
                value={manualForm.membershipPlanId}
                onChange={(e) =>
                  setManualForm((f) => ({ ...f, membershipPlanId: e.target.value }))
                }
              >
                <option value="">
                  {t('membership.selectPlanOption', { defaultValue: 'Selecciona un plan...' })}
                </option>
                {plans
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ${Number(p.price).toLocaleString(i18n.language)}
                    </option>
                  ))}
              </Select>

              <Input
                label={t('home.document')}
                required
                placeholder="Ej. 1085123456"
                value={manualForm.documentNumber}
                onChange={(e) =>
                  setManualForm((f) => ({ ...f, documentNumber: e.target.value }))
                }
              />

              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-900/50">
                <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                  {t('membership.newClientHint', {
                    defaultValue: 'Datos del cliente (obligatorios si la cédula aún no está registrada):',
                  })}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label={t('home.firstName')}
                    placeholder="Nombre"
                    value={manualForm.firstName}
                    onChange={(e) => setManualForm((f) => ({ ...f, firstName: e.target.value }))}
                  />
                  <Input
                    label={t('home.lastName')}
                    placeholder="Apellido"
                    value={manualForm.firstLastName}
                    onChange={(e) =>
                      setManualForm((f) => ({ ...f, firstLastName: e.target.value }))
                    }
                  />
                  <Input
                    label={t('login.email')}
                    type="email"
                    placeholder="cliente@correo.com"
                    value={manualForm.email}
                    onChange={(e) => setManualForm((f) => ({ ...f, email: e.target.value }))}
                  />
                  <Input
                    label={t('home.cellphone')}
                    placeholder="310..."
                    value={manualForm.cellphone}
                    onChange={(e) => setManualForm((f) => ({ ...f, cellphone: e.target.value }))}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={manualForm.isStudentDiscount}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, isStudentDiscount: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                {t('membership.studentDiscount', { defaultValue: 'Aplica tarifa / convenio estudiante' })}
              </label>

              {manualError && (
                <p className="text-sm text-red-600 dark:text-red-400">{manualError}</p>
              )}
            </form>
          </Modal>

          {/* Modal Comprobante de Pago Manual con Código de 5 dígitos y QR */}
          <Modal
            variant="center"
            size="sm"
            open={manualReceipt !== null}
            onClose={() => setManualReceipt(null)}
            title={t('membership.receiptTitle', { defaultValue: 'Membresía activada' })}
            footer={
              <Button className="w-full" onClick={() => setManualReceipt(null)}>
                {t('ui.close')}
              </Button>
            }
          >
            {manualReceipt && (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                </div>

                <div>
                  <p className="text-base font-bold text-gray-900 dark:text-gray-100">
                    {manualReceipt.memberName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    CC {manualReceipt.documentNumber} · {manualReceipt.planName}
                  </p>
                </div>

                {manualReceipt.accessCode && (
                  <div className="rounded-2xl border border-brand-500/30 bg-brand-50/60 p-4 dark:bg-brand-950/30">
                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      {t('access.codeLabel', { defaultValue: 'Código de acceso (5 dígitos)' })}
                    </p>
                    <div className="mt-1 flex items-center justify-center gap-2">
                      <span className="font-mono text-3xl font-extrabold tracking-[0.25em] text-brand-600 dark:text-brand-400">
                        {manualReceipt.accessCode}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label="Copiar código"
                        onClick={() => {
                          void navigator.clipboard.writeText(manualReceipt.accessCode!);
                          toast.success(
                            t('membership.codeCopied', { defaultValue: 'Código copiado' }),
                          );
                        }}
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}

                {manualReceipt.qrDataUrl && (
                  <div className="flex flex-col items-center gap-1.5">
                    <img
                      src={manualReceipt.qrDataUrl}
                      alt="Código QR de acceso"
                      className="h-44 w-44 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-700"
                    />
                    <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('membership.qrHint', {
                        defaultValue: 'Escaneable en recepción para ingreso rápido',
                      })}
                    </span>
                  </div>
                )}

                <dl className="space-y-1.5 rounded-xl bg-gray-50 p-3 text-left text-xs dark:bg-gray-800/60">
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">{t('membership.colAmount')}</dt>
                    <dd className="font-semibold text-gray-900 dark:text-gray-100">
                      ${manualReceipt.amountPaid.toLocaleString(i18n.language)} COP
                    </dd>
                  </div>
                  {manualReceipt.endDate && (
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">{t('membership.colEnd')}</dt>
                      <dd className="font-semibold text-gray-900 dark:text-gray-100">
                        {new Date(manualReceipt.endDate).toLocaleDateString(i18n.language)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )}
          </Modal>
        </div>
      </FadeIn>
    );
  }

  // ---------------- Render para Socio normal ----------------
  const active = (historyQuery.data ?? [])
    .filter(
      (m) =>
        m.paymentStatus === 'paid' &&
        (typeof m.evaluation?.isUsableForAccess === 'boolean'
          ? m.evaluation.isUsableForAccess
          : new Date(m.endDate).getTime() > Date.now()),
    )
    .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime())[0];
  const activePlanPrice = Number(active?.membershipPlan?.price ?? 0);

  const historyColumns: TableColumn<Membership>[] = [
    {
      key: 'plan',
      label: t('membership.colPlan'),
      render: (m) => (
        <span className="font-medium text-gray-900 dark:text-gray-100">
          {m.membershipPlan?.name ?? '—'}
        </span>
      ),
    },
    {
      key: 'start',
      label: t('membership.colStart'),
      render: (m) => new Date(m.startDate).toLocaleDateString(i18n.language),
    },
    {
      key: 'end',
      label: t('membership.colEnd'),
      render: (m) => new Date(m.endDate).toLocaleDateString(i18n.language),
    },
    {
      key: 'status',
      label: t('membership.colStatus'),
      render: (m) => (
        <Badge variant={statusVariant(m.paymentStatus)}>
          {t(`status.${m.paymentStatus}`, { defaultValue: m.paymentStatus })}
        </Badge>
      ),
    },
    {
      key: 'amount',
      label: t('membership.colAmount'),
      className: 'text-right',
      headerClassName: 'text-right',
      render: (m) => `$${Number(m.amountPaid).toLocaleString(i18n.language)}`,
    },
  ];

  return (
    <FadeIn>
      <div className="space-y-6">
        <PageHeader title={t('membership.title')} subtitle={t('membership.subtitle')} />

        {historyQuery.isLoading ? (
          <div className="space-y-3 rounded-2xl border border-gray-200 bg-white/80 p-5 dark:border-gray-800 dark:bg-gray-900/80">
            <div className="h-6 w-40 animate-pulse rounded bg-gray-200 dark:bg-gray-800" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl bg-gray-200 dark:bg-gray-800"
                />
              ))}
            </div>
            <div className="h-2.5 w-full animate-pulse rounded-full bg-gray-200 dark:bg-gray-800" />
          </div>
        ) : active ? (
          <MembershipHero membership={active} />
        ) : (
          <EmptyState
            icon={CreditCard}
            title={t('membership.noActive')}
            description={t('membership.noActiveDesc')}
          />
        )}

        <Card>
          <CardHeader>
            <CardTitle icon={CreditCard} tone="brand">
              {t('membership.buyTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {plansQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-44 animate-pulse rounded-2xl border border-gray-200 bg-gray-100 dark:border-gray-800 dark:bg-gray-800"
                  />
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {plans
                    .filter((p) => p.isActive)
                    .map((plan) => {
                      const disabled = !!active && plan.price <= activePlanPrice;
                      const isCurrent = !!active && plan.id === active.membershipPlan?.id;
                      return (
                        <PlanCard
                          key={plan.id}
                          plan={plan}
                          selected={selectedPlanId === plan.id}
                          disabled={disabled}
                          isCurrent={isCurrent}
                          onSelect={setSelectedPlanId}
                        />
                      );
                    })}
                </div>

                <div className="flex flex-col items-stretch gap-3 border-t border-gray-200 pt-4 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {selectedPlanId ? t('membership.planSelected') : t('membership.selectPrompt')}
                  </p>
                  <Button
                    isLoading={checkoutMutation.isPending}
                    disabled={!selectedPlanId}
                    leftIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => selectedPlanId && checkoutMutation.mutate(selectedPlanId)}
                  >
                    {t('membership.startPurchase')}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle icon={History} tone="gray">
              {t('membership.historyTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {historyQuery.isLoading ? (
              <SkeletonTable rows={4} cols={5} />
            ) : historyQuery.isError ? (
              <EmptyState
                icon={History}
                title={t('membership.historyError')}
                description={getApiErrorMessage(historyQuery.error, t('membership.tryAgain'))}
                action={
                  <Button
                    variant="outline"
                    leftIcon={<History className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void historyQuery.refetch()}
                  >
                    {t('membership.retry')}
                  </Button>
                }
              />
            ) : (historyQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={History}
                title={t('membership.noHistory')}
                description={t('membership.noHistoryDesc')}
              />
            ) : (
              <Table<Membership>
                columns={historyColumns}
                rows={historyQuery.data ?? []}
                rowKey={(m) => m.id}
                emptyIcon={History}
                emptyTitle={t('membership.noHistory')}
                emptyDescription={t('membership.noHistoryDesc')}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </FadeIn>
  );
}

export default MyMembershipPage;

