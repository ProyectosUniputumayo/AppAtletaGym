import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  Plus,
  QrCode,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import api, { getApiErrorMessage } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  useToast,
  PageHeader,
  StatCards,
  type StatItem,
  Card,
  CardContent,
  Table,
  type TableColumn,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  EmptyState,
  FadeIn,
} from '@/shared';

interface UserRow {
  id: number | string;
  email: string;
  isActive?: boolean;
  createdAt?: string;
  created_at?: string;
  roles?: Array<string | { name?: string }>;
}

interface RoleItem {
  id: number | string;
  name: string;
}

interface MembershipPlanOption {
  id: string;
  name: string;
  price: number | string;
  isActive?: boolean;
}

interface Flow1FormState {
  membershipPlanId: string;
  documentNumber: string;
  firstName: string;
  firstLastName: string;
  email: string;
  cellphone: string;
  isStudentDiscount: boolean;
  createAccountOnly: boolean;
  password: string;
  role: string;
}

const EMPTY_FLOW1_FORM: Flow1FormState = {
  membershipPlanId: '',
  documentNumber: '',
  firstName: '',
  firstLastName: '',
  email: '',
  cellphone: '',
  isStudentDiscount: false,
  createAccountOnly: false,
  password: '',
  role: 'User',
};

interface ReceiptData {
  memberName: string;
  documentNumber: string;
  email?: string;
  planName: string;
  amountPaid: number;
  endDate?: string;
  accessCode?: string;
  qrDataUrl?: string;
}

function roleLabel(roles?: UserRow['roles']): string {
  if (!roles?.length) return 'User';
  return roles.map((r) => (typeof r === 'string' ? r : r.name ?? '')).filter(Boolean).join(', ');
}

function roleBadgeVariant(label: string) {
  const lower = label.toLowerCase();
  if (lower.includes('superadmin')) return 'purple' as const;
  if (lower.includes('admin')) return 'blue' as const;
  return 'gray' as const;
}

export function UsersListPage() {
  const { t, i18n } = useTranslation('gym');
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<Flow1FormState>(EMPTY_FLOW1_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<UserRow | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const canAccess = hasPermission('users:*');

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<UserRow[]>('/users')).data,
    enabled: canAccess,
    retry: 0,
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await api.get<RoleItem[]>('/roles')).data,
    enabled: canAccess,
    retry: 0,
  });

  const plansQuery = useQuery({
    queryKey: ['membership-plans'],
    queryFn: async () => (await api.get<MembershipPlanOption[]>('/membership-plans')).data,
    enabled: canAccess,
    retry: 0,
  });

  useEffect(() => {
    const firstRole = rolesQuery.data?.[0]?.name;
    const firstActivePlan = plansQuery.data?.find((p) => p.isActive !== false)?.id ?? '';
    if (firstRole || firstActivePlan) {
      setForm((prev) => ({
        ...prev,
        role: prev.role || firstRole || 'User',
        membershipPlanId: prev.membershipPlanId || firstActivePlan,
      }));
    }
  }, [rolesQuery.data, plansQuery.data]);

  const flow1CheckoutMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        membershipPlanId: form.membershipPlanId,
        documentNumber: form.documentNumber.trim(),
        email: form.email.trim(),
        firstName: form.firstName.trim(),
        firstLastName: form.firstLastName.trim(),
        cellphone: form.cellphone.trim(),
        isStudentDiscount: form.isStudentDiscount,
        paymentType: 'manual',
      };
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
          // Si no expone /people/:id/card, mostramos lo recibido en checkout
        }
      }

      const selectedPlan = (plansQuery.data ?? []).find((p) => p.id === form.membershipPlanId);
      const fullName =
        person && (person.firstName || person.firstLastName)
          ? `${person.firstName ?? ''} ${person.firstLastName ?? ''}`.trim()
          : `${form.firstName.trim()} ${form.firstLastName.trim()}`.trim() ||
            `CC ${form.documentNumber.trim()}`;

      toast.success(
        res?.message ??
          t('users.flow1Success', {
            defaultValue: 'Cliente registrado y membresía manual activada',
          }),
      );

      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['people'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-user-memberships'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-user-memberships'] });

      setModalOpen(false);
      setReceipt({
        memberName: fullName,
        documentNumber: form.documentNumber.trim(),
        email: form.email.trim() || undefined,
        planName: membership?.membershipPlan?.name ?? selectedPlan?.name ?? '—',
        amountPaid: Number(membership?.amountPaid ?? selectedPlan?.price ?? 0),
        endDate: membership?.endDate,
        accessCode,
        qrDataUrl,
      });

      const defaultPlanId = plansQuery.data?.find((p) => p.isActive !== false)?.id ?? '';
      setForm({
        ...EMPTY_FLOW1_FORM,
        membershipPlanId: defaultPlanId,
        role: rolesQuery.data?.[0]?.name ?? 'User',
      });
      setFormError(null);
    },
    onError: (err) =>
      setFormError(
        getApiErrorMessage(
          err,
          t('users.flow1Error', {
            defaultValue: 'No se pudo completar el checkout manual del cliente',
          }),
        ),
      ),
  });

  const createAccountMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/users', {
          email: form.email.trim(),
          password: form.password,
          role: form.role,
        })
      ).data,
    onSuccess: () => {
      toast.success(t('users.created'));
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      setModalOpen(false);
      setForm({
        ...EMPTY_FLOW1_FORM,
        membershipPlanId: plansQuery.data?.find((p) => p.isActive !== false)?.id ?? '',
        role: rolesQuery.data?.[0]?.name ?? 'User',
      });
      setFormError(null);
    },
    onError: (err) => setFormError(getApiErrorMessage(err, t('users.createError'))),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number | string) => (await api.delete(`/users/${id}`)).data,
    onSuccess: () => {
      toast.success(t('users.deleted'));
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      setPendingDelete(null);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, t('users.deleteError')));
      setPendingDelete(null);
    },
  });

  if (!canAccess) {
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
    setFormError(null);

    if (form.createAccountOnly) {
      if (!form.email.trim() || form.password.length < 6) {
        setFormError(t('users.errEmailPass'));
        return;
      }
      createAccountMutation.mutate();
      return;
    }

    if (!form.membershipPlanId) {
      setFormError(
        t('users.errPlanRequired', { defaultValue: 'Selecciona un plan de membresía' }),
      );
      return;
    }
    if (!form.documentNumber.trim()) {
      setFormError(
        t('users.errDocRequired', { defaultValue: 'El número de cédula es obligatorio' }),
      );
      return;
    }
    if (!form.firstName.trim() || !form.firstLastName.trim()) {
      setFormError(
        t('users.errNameRequired', { defaultValue: 'Nombre y apellido son obligatorios' }),
      );
      return;
    }
    if (!form.email.trim()) {
      setFormError(t('users.errEmailPass'));
      return;
    }

    flow1CheckoutMutation.mutate();
  }

  const users = usersQuery.data ?? [];
  const needle = search.trim().toLowerCase();
  const filtered = needle
    ? users.filter(
        (u) =>
          u.email.toLowerCase().includes(needle) || String(u.id).toLowerCase().includes(needle),
      )
    : users;

  const activeCount = users.filter((u) => u.isActive !== false).length;
  const stats: StatItem[] = [
    { label: t('users.total'), value: users.length, icon: Users },
    {
      label: t('users.active'),
      value: activeCount,
      icon: Shield,
      iconClassName:
        'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300',
    },
    {
      label: t('users.filtered'),
      value: filtered.length,
      icon: Search,
      iconClassName: 'bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-300',
    },
  ];

  const columns: TableColumn<UserRow>[] = [
    {
      key: 'id',
      label: t('users.colId'),
      className: 'w-20 font-mono text-xs text-gray-500 dark:text-gray-400',
      render: (u) => `#${u.id}`,
    },
    {
      key: 'email',
      label: t('users.colEmail'),
      render: (u) => <span className="font-medium text-gray-900 dark:text-gray-100">{u.email}</span>,
    },
    {
      key: 'role',
      label: t('users.colRole'),
      render: (u) => {
        const label = roleLabel(u.roles);
        return <Badge variant={roleBadgeVariant(label)}>{label}</Badge>;
      },
    },
    {
      key: 'status',
      label: t('users.colStatus'),
      render: (u) => (
        <Badge variant={u.isActive === false ? 'gray' : 'green'}>
          {u.isActive === false ? t('users.statusInactive') : t('users.statusActive')}
        </Badge>
      ),
    },
    {
      key: 'created',
      label: t('users.colCreated'),
      render: (u) => {
        const raw = u.createdAt ?? u.created_at;
        return raw ? new Date(raw).toLocaleDateString(i18n.language) : '—';
      },
    },
    {
      key: 'actions',
      label: '',
      className: 'w-14 text-right',
      render: (u) => (
        <button
          type="button"
          onClick={() => setPendingDelete(u)}
          aria-label={t('users.deleteAria', { email: u.email })}
          className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  const isSubmitting = flow1CheckoutMutation.isPending || createAccountMutation.isPending;

  return (
    <FadeIn>
      <div className="space-y-6">
        <PageHeader
          title={t('users.title')}
          subtitle={t('users.subtitle')}
          actions={
            <Button
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setFormError(null);
                setModalOpen(true);
              }}
            >
              {t('users.newBtn', { defaultValue: 'Nuevo cliente / checkout' })}
            </Button>
          }
        />

        <StatCards items={stats} columns={3} loading={usersQuery.isLoading} />

        <Card>
          <CardContent className="space-y-4">
            <div className="max-w-sm">
              <Input
                placeholder={t('users.searchPlaceholder')}
                icon={<Search className="h-4 w-4" aria-hidden="true" />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <Table<UserRow>
              columns={columns}
              rows={filtered}
              rowKey={(u) => u.id}
              loading={usersQuery.isLoading}
              error={
                usersQuery.isError
                  ? getApiErrorMessage(usersQuery.error, t('users.loadError'))
                  : null
              }
              onRetry={() => void usersQuery.refetch()}
              emptyIcon={Users}
              emptyTitle={t('users.emptyTitle')}
              emptyDescription={t('users.emptyDesc')}
            />
          </CardContent>
        </Card>

        {/* Modal Flujo 1: Alta presencial con /user-memberships/checkout (paymentType: "manual") */}
        <Modal
          open={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setFormError(null);
          }}
          title={
            form.createAccountOnly
              ? t('users.createTitle')
              : t('users.flow1Title', { defaultValue: 'Registro presencial y checkout manual' })
          }
          subtitle={
            form.createAccountOnly
              ? t('users.createSubtitle')
              : t('users.flow1Subtitle', {
                  defaultValue:
                    'Registra al cliente en recepción y activa su membresía con pago manual.',
                })
          }
          footer={
            <>
              <Button
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setModalOpen(false)}
              >
                {t('ui.cancel')}
              </Button>
              <Button
                type="submit"
                form="flow1-user-form"
                isLoading={isSubmitting}
                leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
              >
                {form.createAccountOnly
                  ? t('users.createBtn')
                  : t('users.flow1Submit', { defaultValue: 'Registrar y activar' })}
              </Button>
            </>
          }
        >
          <form id="flow1-user-form" onSubmit={handleSubmit} className="space-y-4">
            <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs font-medium text-gray-700 dark:border-gray-800 dark:bg-gray-800/50 dark:text-gray-300">
              <input
                type="checkbox"
                checked={form.createAccountOnly}
                onChange={(e) =>
                  setForm((f) => ({ ...f, createAccountOnly: e.target.checked }))
                }
                className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              {t('users.accountOnlyToggle', {
                defaultValue: 'Crear solo cuenta técnica en /users (sin activar membresía)',
              })}
            </label>

            {form.createAccountOnly ? (
              <>
                <Input
                  label={t('login.email')}
                  type="email"
                  required
                  placeholder={t('login.emailPlaceholder')}
                  icon={<Mail className="h-4 w-4" aria-hidden="true" />}
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
                <Input
                  label={t('login.password')}
                  type="password"
                  required
                  placeholder={t('users.passwordHint')}
                  icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                />
                <Select
                  label={t('users.roleLabel')}
                  value={form.role}
                  onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                >
                  {(rolesQuery.data ?? []).map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                  {!rolesQuery.data?.length && <option value="User">User</option>}
                </Select>
              </>
            ) : (
              <>
                <Select
                  label={t('membership.colPlan')}
                  required
                  value={form.membershipPlanId}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, membershipPlanId: e.target.value }))
                  }
                >
                  <option value="">
                    {t('membership.selectPlanOption', { defaultValue: 'Selecciona un plan...' })}
                  </option>
                  {(plansQuery.data ?? [])
                    .filter((p) => p.isActive !== false)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — ${Number(p.price).toLocaleString(i18n.language)}
                      </option>
                    ))}
                </Select>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label={t('home.document')}
                    required
                    placeholder="1002938475"
                    value={form.documentNumber}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, documentNumber: e.target.value }))
                    }
                  />
                  <Input
                    label={t('home.cellphone')}
                    placeholder="3109876543"
                    value={form.cellphone}
                    onChange={(e) => setForm((f) => ({ ...f, cellphone: e.target.value }))}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label={t('home.firstName')}
                    required
                    placeholder="Carlos"
                    value={form.firstName}
                    onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                  />
                  <Input
                    label={t('home.lastName')}
                    required
                    placeholder="Pérez"
                    value={form.firstLastName}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, firstLastName: e.target.value }))
                    }
                  />
                </div>

                <Input
                  label={t('login.email')}
                  type="email"
                  required
                  placeholder="carlos.presencial@example.com"
                  icon={<Mail className="h-4 w-4" aria-hidden="true" />}
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />

                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={form.isStudentDiscount}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, isStudentDiscount: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                  {t('membership.studentDiscount', {
                    defaultValue: 'Aplica tarifa / descuento estudiante',
                  })}
                </label>
              </>
            )}

            {formError && (
              <p className="text-sm text-red-600 dark:text-red-400">{formError}</p>
            )}
          </form>
        </Modal>

        {/* Modal Comprobante de Checkout Flujo 1 (Código 5 dígitos y QR) */}
        <Modal
          variant="center"
          size="sm"
          open={receipt !== null}
          onClose={() => setReceipt(null)}
          title={t('membership.receiptTitle', { defaultValue: 'Membresía activada' })}
          footer={
            <Button className="w-full" onClick={() => setReceipt(null)}>
              {t('ui.close')}
            </Button>
          }
        >
          {receipt && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>

              <div>
                <p className="text-base font-bold text-gray-900 dark:text-gray-100">
                  {receipt.memberName}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  CC {receipt.documentNumber} · {receipt.planName}
                </p>
              </div>

              {receipt.accessCode && (
                <div className="rounded-2xl border border-brand-500/30 bg-brand-50/60 p-4 dark:bg-brand-950/30">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {t('access.codeLabel', { defaultValue: 'Código de acceso (5 dígitos)' })}
                  </p>
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <span className="font-mono text-3xl font-extrabold tracking-[0.25em] text-brand-600 dark:text-brand-400">
                      {receipt.accessCode}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Copiar código"
                      onClick={() => {
                        void navigator.clipboard.writeText(receipt.accessCode!);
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

              {receipt.qrDataUrl && (
                <div className="flex flex-col items-center gap-1.5">
                  <img
                    src={receipt.qrDataUrl}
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
                {receipt.email && (
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">{t('login.email')}</dt>
                    <dd className="font-medium text-gray-900 dark:text-gray-100">
                      {receipt.email}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-gray-500 dark:text-gray-400">{t('membership.colAmount')}</dt>
                  <dd className="font-semibold text-gray-900 dark:text-gray-100">
                    ${receipt.amountPaid.toLocaleString(i18n.language)} COP
                  </dd>
                </div>
                {receipt.endDate && (
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">{t('membership.colEnd')}</dt>
                    <dd className="font-semibold text-gray-900 dark:text-gray-100">
                      {new Date(receipt.endDate).toLocaleDateString(i18n.language)}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}
        </Modal>

        <Modal
          variant="center"
          size="sm"
          open={pendingDelete !== null}
          onClose={() => setPendingDelete(null)}
          title={t('users.deleteTitle')}
          subtitle={t('users.deleteDesc', { email: pendingDelete?.email ?? '' })}
          footer={
            <>
              <Button
                variant="outline"
                disabled={deleteMutation.isPending}
                onClick={() => setPendingDelete(null)}
              >
                {t('ui.cancel')}
              </Button>
              <Button
                variant="danger"
                isLoading={deleteMutation.isPending}
                onClick={() => pendingDelete && deleteMutation.mutate(pendingDelete.id)}
              >
                {t('users.deleteConfirm')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {t('users.deleteDesc', { email: pendingDelete?.email ?? '' })}
          </p>
        </Modal>
      </div>
    </FadeIn>
  );
}

export default UsersListPage;