import { useState } from 'react';
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  getGetBranchesQueryKey,
  getGetEmployeesQueryKey,
  getGetOrganizationContextQueryKey,
  useCreateEmployee,
  useGetBranches,
  useGetEmployees,
  useSendEmployeeEmailInvitation,
  useUpdateEmployee,
} from '@workspace/api-client-react';
import type { Employee, EmployeeInput } from '@workspace/api-client-react';
import {
  canConfigureEmployeeMenu,
  canEmployeeAccessMenu,
  getEmployeeMenuSettingValue,
  materializeEmployeeMenuPermissions,
  type EmployeeMenuAction,
  type EmployeeMenuKey,
  type EmployeeMenuPermissionOverrides,
  type EmployeeRole,
} from '@/lib/employee-menu-permissions';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useForm } from 'react-hook-form';
import { AlertCircle, Check, LockKeyhole, Mail, RefreshCw, ShieldCheck, UserPlus, UserRound } from 'lucide-react';

const menuItems: { key: EmployeeMenuKey; label: string; hint: string }[] = [
  { key: 'dashboard', label: 'Dashboard', hint: 'Güvenli üretim özeti' },
  { key: 'orders', label: 'Siparişler', hint: 'Müşteri siparişleri' },
  { key: 'planning', label: 'Planlama / MRP', hint: 'Üretim planları' },
  { key: 'workOrders', label: 'İş emirleri', hint: 'Üretim takibi' },
  { key: 'operations', label: 'Operasyonlar', hint: 'İşlem kayıtları' },
  { key: 'quality', label: 'Kalite Kontrol', hint: 'İsteğe bağlı bölüm erişimi' },
  { key: 'shipments', label: 'Sevkiyat', hint: 'İsteğe bağlı bölüm erişimi' },
  { key: 'recipes', label: 'Stok Reçeteleri', hint: 'Ürün bileşenleri' },
  { key: 'mrpRecipes', label: 'MRP Reçeteleri', hint: 'Planlama reçeteleri' },
  { key: 'definitions', label: 'Üretim Tanımları', hint: 'İstasyon ve vardiyalar' },
  { key: 'accounts', label: 'Cari Hesaplar', hint: 'Müşteri ve tedarikçiler' },
  { key: 'stock', label: 'Stok / Depo', hint: 'Stok ve depo kayıtları' },
  { key: 'invoices', label: 'Faturalar', hint: 'Finansal belgeler' },
  { key: 'organization', label: 'Organizasyon', hint: 'Çalışma alanı' },
  { key: 'reports', label: 'Raporlar', hint: 'İşletme raporları' },
  { key: 'accounting', label: 'Muhasebe Paneli', hint: 'Muhasebe fişleri ve hesap planı' },
  { key: 'settings', label: 'Ayarlar', hint: 'Sistem ayarları' },
];

const roles: { value: EmployeeRole; label: string; description: string }[] = [
  { value: 'admin', label: 'Yönetici', description: 'Tüm menülerde görüntüleme ve düzenleme' },
  { value: 'planner', label: 'Planlayıcı', description: 'Planlama ve iş emirlerini düzenler' },
  { value: 'operator', label: 'Operatör', description: 'Operasyonları günceller; stokları görüntüler' },
  { value: 'viewer', label: 'Görüntüleyici', description: 'Üretim ve stokları görüntüler' },
];

const employeeSchema = z.object({
  branchId: z.string().min(1, 'Bir şube seçin.'),
  employeeCode: z.string().trim().min(1, 'Çalışan kodu gereklidir.'),
  name: z.string().trim().min(1, 'Ad gereklidir.'),
  surname: z.string().trim().min(1, 'Soyad gereklidir.'),
  loginEmail: z.string().trim().email('Geçerli bir e-posta adresi girin.'),
  role: z.enum(['admin', 'planner', 'operator', 'viewer']),
  menuPermissions: z.object({
    dashboard: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    orders: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    planning: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    workOrders: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    operations: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    quality: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    shipments: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    recipes: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    mrpRecipes: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    definitions: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    accounts: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    stock: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    invoices: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    organization: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    reports: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    accounting: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
    settings: z.object({ view: z.boolean().optional(), edit: z.boolean().optional() }).optional(),
  }),
});
type EmployeeFormValues = z.infer<typeof employeeSchema>;
type EmployeeDraft = {
  role: EmployeeRole;
  menuPermissions: EmployeeMenuPermissionOverrides;
  loginEmail: string;
};

const initialValues: EmployeeFormValues = {
  branchId: '',
  employeeCode: '',
  name: '',
  surname: '',
  loginEmail: '',
  role: 'operator',
  menuPermissions: {},
};

function roleLabel(role: EmployeeRole) {
  return roles.find((item) => item.value === role)?.label ?? role;
}

function displayName(employee: Employee) {
  return `${employee.name} ${employee.surname}`.trim();
}

function normalizeLoginEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() ?? '';
}

function AccessSwitch({ checked, disabled, label, onChange, testId }: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onChange: (checked: boolean) => void;
  testId: string;
}) {
  return (
    <label className={`inline-flex min-h-8 items-center gap-2 rounded-md px-2 text-xs ${disabled ? 'cursor-not-allowed text-muted-foreground/60' : 'cursor-pointer text-foreground hover:bg-muted/60'}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="size-3.5 accent-primary disabled:cursor-not-allowed" data-testid={testId} />
      <span>{label}</span>
    </label>
  );
}

function PermissionGrid({ role, permissions, onChange, prefix }: {
  role: EmployeeRole;
  permissions: EmployeeMenuPermissionOverrides;
  onChange: (permissions: EmployeeMenuPermissionOverrides) => void;
  prefix: string;
}) {
  const toggle = (menu: EmployeeMenuKey, action: EmployeeMenuAction, checked: boolean) => {
    const next = materializeEmployeeMenuPermissions(role, permissions);
    const current = { ...next[menu] };
    if (action === 'view') {
      current.view = checked;
      if (!checked) current.edit = false;
    } else {
      current.edit = checked;
    }
    next[menu] = current;
    onChange(next);
  };

  return (
    <div className="overflow-hidden rounded-lg border border-border/80">
      <div className="grid grid-cols-[minmax(100px,1fr)_76px_76px] items-center border-b border-border/80 bg-muted/45 px-3 py-2 sm:grid-cols-[minmax(130px,1fr)_92px_92px]">
        <span className="text-[9px] font-bold uppercase tracking-[.12em] text-muted-foreground">Menü erişimi</span>
        <span className="text-center text-[9px] font-bold uppercase tracking-[.1em] text-muted-foreground">Görüntüle</span>
        <span className="text-center text-[9px] font-bold uppercase tracking-[.1em] text-muted-foreground">Düzenle</span>
      </div>
      {menuItems.map((menu) => {
        const canView = canConfigureEmployeeMenu(role, menu.key, 'view');
        const canEdit = canConfigureEmployeeMenu(role, menu.key, 'edit');
        const view = getEmployeeMenuSettingValue(role, permissions, menu.key, 'view');
        const edit = view && getEmployeeMenuSettingValue(role, permissions, menu.key, 'edit');
        return (
          <div key={menu.key} className="grid grid-cols-[minmax(100px,1fr)_76px_76px] items-center border-b border-border/60 px-3 py-1 last:border-b-0 sm:grid-cols-[minmax(130px,1fr)_92px_92px]">
            <div className="min-w-0 py-1"><p className="text-xs font-medium">{menu.label}</p><p className="text-[10px] text-muted-foreground">{menu.hint}</p></div>
            <div className="flex justify-center"><AccessSwitch checked={view} disabled={!canView} label={view ? 'Açık' : 'Kapalı'} testId={`${prefix}-permission-${menu.key}-view`} onChange={(checked) => toggle(menu.key, 'view', checked)} /></div>
            <div className="flex justify-center"><AccessSwitch checked={edit} disabled={!canEdit || !view} label={edit ? 'Açık' : 'Kapalı'} testId={`${prefix}-permission-${menu.key}-edit`} onChange={(checked) => toggle(menu.key, 'edit', checked)} /></div>
          </div>
        );
      })}
    </div>
  );
}

function EmployeeAccessRow({ employee, branchName, saving, inviting, invitationError, onSave, onInvite }: {
  employee: Employee;
  branchName: string;
  saving: boolean;
  inviting: boolean;
  invitationError: string;
  onSave: (employee: Employee, draft: EmployeeDraft) => Promise<Employee>;
  onInvite: (employee: Employee) => Promise<void>;
}) {
  const original: EmployeeDraft = {
    role: employee.role,
    menuPermissions: employee.menuPermissions ?? {},
    loginEmail: normalizeLoginEmail(employee.loginEmail),
  };
  const [draft, setDraft] = useState<EmployeeDraft>(original);
  const [error, setError] = useState('');
  const draftEmail = normalizeLoginEmail(draft.loginEmail);
  const emailChanged = !employee.accountLinked && draftEmail !== original.loginEmail;
  const emailValid = draftEmail === '' || z.string().email().safeParse(draftEmail).success;
  const sendInvitationAfterSave =
    emailChanged && emailValid && Boolean(draftEmail) && employee.status === 'active';
  const dirty =
    draft.role !== original.role ||
    JSON.stringify(draft.menuPermissions) !== JSON.stringify(original.menuPermissions) ||
    emailChanged;
  const save = async () => {
    setError('');
    if (!emailValid) {
      setError('Geçerli bir giriş e-posta adresi girin.');
      return;
    }
    try {
      const updated = await onSave(employee, { ...draft, loginEmail: draftEmail });
      setDraft({
        role: updated.role,
        menuPermissions: updated.menuPermissions ?? {},
        loginEmail: normalizeLoginEmail(updated.loginEmail),
      });
      if (sendInvitationAfterSave) await onInvite(updated);
    } catch {
      setError('Çalışan bilgileri kaydedilemedi. Değişiklikleriniz korunuyor; yeniden deneyin.');
    }
  };

  return (
    <AccordionItem value={employee.id} className="border-border/80 last:border-b-0" data-testid={`row-employee-${employee.id}`}>
      <AccordionTrigger className="gap-3 px-4 py-4 text-left hover:no-underline sm:px-5">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-primary/15 bg-primary/5 text-sm font-bold text-primary">{employee.name.slice(0, 1)}{employee.surname.slice(0, 1)}</div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="truncate text-sm font-semibold" data-testid={`text-employee-name-${employee.id}`}>{displayName(employee)}</p>
              <span className="mono text-[10px] tracking-wide text-muted-foreground">{employee.employeeCode}</span>
            </div>
            <p className="mt-1 break-all text-xs text-muted-foreground" data-testid={`text-employee-email-${employee.id}`}>{employee.loginEmail || 'E-posta tanımlanmamış'}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${employee.accountLinked ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`} data-testid={`status-account-linked-${employee.id}`}><span className={`size-1.5 rounded-full ${employee.accountLinked ? 'bg-emerald-600' : 'bg-amber-500'}`} />{employee.accountLinked ? 'Hesap bağlı' : 'Hesap bağlı değil'}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${employee.invitationPending ? 'bg-sky-50 text-sky-800' : 'bg-muted text-muted-foreground'}`} data-testid={`status-invitation-${employee.id}`}>{employee.invitationPending ? 'Davet bekliyor' : employee.accountLinked ? 'Davet tamamlandı' : 'Davet gönderilmedi'}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${employee.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{employee.status === 'active' ? 'Aktif' : 'Pasif'}</span>
              <span className="text-[10px] text-muted-foreground">{branchName}</span>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-[10px] font-semibold text-foreground sm:ml-3">Rol · {roleLabel(draft.role)}</span>
        </div>
      </AccordionTrigger>
      <AccordionContent className="border-t border-border/60 bg-muted/15 px-4 pb-4 pt-4 sm:px-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(180px,0.8fr)_minmax(240px,1.2fr)]">
            <div>
              <label className="block w-full max-w-xs"><span className="control-label">Rol</span><select value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as EmployeeRole }))} className="h-9 w-full rounded-md border border-input bg-card px-3 text-xs font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring" data-testid={`select-role-${employee.id}`}>{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label>
              <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{roles.find((role) => role.value === draft.role)?.description}</span>
            </div>
            {!employee.accountLinked && (
              <label className="block w-full">
                <span className="control-label">Giriş e-posta adresi</span>
                <Input
                  type="email"
                  autoComplete="email"
                  value={draft.loginEmail}
                  onChange={(event) => {
                    setDraft((current) => ({ ...current, loginEmail: event.target.value }));
                    setError('');
                  }}
                  placeholder="ad@firma.com"
                  aria-invalid={!emailValid}
                  data-testid={`input-employee-email-${employee.id}`}
                />
                {draftEmail && !emailValid && <span className="mt-1 block text-[10px] text-destructive" role="alert">Geçerli bir e-posta adresi girin.</span>}
                <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">
                  E-posta değişikliği kaydedilince yeni adrese davet gönderilir.
                </span>
              </label>
            )}
          </div>
          {!employee.accountLinked && (
            <div className="shrink-0">
              <Button size="sm" variant={employee.invitationPending ? 'outline' : 'secondary'} disabled={!employee.loginEmail || employee.status !== 'active' || inviting || emailChanged} onClick={() => void onInvite(employee)} data-testid={`button-invite-${employee.id}`}>
                {inviting ? <><RefreshCw className="size-3.5 animate-spin" /> Gönderiliyor</> : <><Mail className="size-3.5" /> {employee.invitationPending ? 'Davet e-postasını yeniden gönder' : 'Davet e-postası gönder'}</>}
              </Button>
              {emailChanged && <p className="mt-1.5 text-[10px] text-muted-foreground">Yeni adresi kaydetmek için aşağıdaki düğmeyi kullanın.</p>}
              {!employee.loginEmail && <p className="mt-1.5 text-[10px] text-muted-foreground">Davet göndermek için çalışan kaydında e-posta adresi bulunmalıdır.</p>}
              {invitationError && <p className="mt-2 flex items-start gap-1.5 text-xs text-destructive" role="alert" data-testid={`error-invitation-${employee.id}`}><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{invitationError}</p>}
            </div>
          )}
        </div>
        <div className="mt-4"><PermissionGrid role={draft.role} permissions={draft.menuPermissions} prefix={`employee-${employee.id}`} onChange={(menuPermissions) => setDraft((current) => ({ ...current, menuPermissions }))} /></div>
        <div className="mt-3 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-h-5 text-xs" aria-live="polite">{error ? <span className="inline-flex items-center gap-1 text-destructive" role="alert" data-testid={`error-save-${employee.id}`}><AlertCircle className="size-3.5" />{error}</span> : dirty ? <span className="text-amber-700">Kaydedilmemiş değişiklikler</span> : <span className="text-muted-foreground">Düzenleme için görüntüleme izni gerekir; Kalite ve Sevkiyat ayrıca açılabilir.</span>}</div>
          <Button size="sm" variant={dirty ? 'default' : 'outline'} disabled={!dirty || saving} onClick={() => void save()} data-testid={`button-save-permissions-${employee.id}`}>
            {saving
              ? <><RefreshCw className="size-3.5 animate-spin" /> Kaydediliyor</>
              : sendInvitationAfterSave
                ? <><Mail className="size-3.5" /> E-postayı güncelle ve davet gönder</>
                : <><Check className="size-3.5" /> Değişiklikleri kaydet</>}
          </Button>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

export function UsersPermissionsPanel() {
  const { isLoaded, user } = useUser();
  const queryClient = useQueryClient();
  const employeesQuery = useGetEmployees();
  const branchesQuery = useGetBranches();
  const createEmployee = useCreateEmployee();
  const updateEmployee = useUpdateEmployee();
  const sendInvitation = useSendEmployeeEmailInvitation();
  const [showCreate, setShowCreate] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [invitationErrors, setInvitationErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [createdNotice, setCreatedNotice] = useState('');
  const form = useForm<EmployeeFormValues>({ resolver: zodResolver(employeeSchema), defaultValues: initialValues });
  const selectedRole = form.watch('role');
  const formPermissions = form.watch('menuPermissions');
  const employees = employeesQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const loading = employeesQuery.isLoading || branchesQuery.isLoading;
  const hasError = employeesQuery.isError || branchesQuery.isError;
  const activeBranches = branches.filter((branch) => branch.status === 'active');
  const invalidateOrg = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: getGetEmployeesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetBranchesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetOrganizationContextQueryKey() }),
  ]);

  const sendInvite = async (employee: Employee) => {
    setInvitingId(employee.id);
    setInvitationErrors((current) => ({ ...current, [employee.id]: '' }));
    try {
      await sendInvitation.mutateAsync({ id: employee.id });
      await invalidateOrg();
    } catch {
      setInvitationErrors((current) => ({ ...current, [employee.id]: 'Çalışan kaydı korundu ancak davet e-postası gönderilemedi. Yeniden deneyin.' }));
      await invalidateOrg();
    } finally {
      setInvitingId(null);
    }
  };

  const onCreate = async (values: EmployeeFormValues) => {
    setFormError('');
    setCreatedNotice('');
    try {
      const input: EmployeeInput = {
        branchId: values.branchId,
        employeeCode: values.employeeCode.trim(),
        name: values.name.trim(),
        surname: values.surname.trim(),
        status: 'active',
        role: values.role,
        loginEmail: values.loginEmail.trim(),
        menuPermissions: values.menuPermissions,
      };
      const created = await createEmployee.mutateAsync({ data: input });
      await invalidateOrg();
      setShowCreate(false);
      form.reset(initialValues);
      setInvitingId(created.id);
      setCreatedNotice(`${created.name} ${created.surname} kaydedildi. Davet e-postası gönderiliyor…`);
      try {
        await sendInvitation.mutateAsync({ id: created.id });
        await invalidateOrg();
        setCreatedNotice(`Çalışan kaydı oluşturuldu ve davet e-postası ${created.loginEmail ?? input.loginEmail} adresine gönderildi.`);
      } catch {
        setInvitationErrors((current) => ({ ...current, [created.id]: 'Çalışan kaydı oluşturuldu ancak davet e-postası gönderilemedi. Çalışan kaydı korunuyor; aşağıdan yeniden deneyebilirsiniz.' }));
        setCreatedNotice(`${created.name} ${created.surname} kaydedildi. Davet e-postası gönderilemedi; çalışan satırından yeniden deneyin.`);
        await invalidateOrg();
      } finally {
        setInvitingId(null);
      }
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Çalışan kaydedilemedi. Bilgileri kontrol edip tekrar deneyin.');
    }
  };

  const saveEmployee = async (employee: Employee, draft: EmployeeDraft) => {
    setSavingId(employee.id);
    try {
      const emailChanged = !employee.accountLinked &&
        normalizeLoginEmail(draft.loginEmail) !== normalizeLoginEmail(employee.loginEmail);
      const updated = await updateEmployee.mutateAsync({
        id: employee.id,
        data: {
          role: draft.role,
          menuPermissions: draft.menuPermissions,
          ...(emailChanged ? { loginEmail: normalizeLoginEmail(draft.loginEmail) || null } : {}),
        },
      });
      await invalidateOrg();
      return updated;
    } finally {
      setSavingId(null);
    }
  };

  const retry = () => {
    if (employeesQuery.isError) void employeesQuery.refetch();
    if (branchesQuery.isError) void branchesQuery.refetch();
  };
  const ownerName = user?.fullName || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Firma sahibi';
  const ownerEmail = user?.primaryEmailAddress?.emailAddress || '—';

  return (
    <div className="max-w-5xl space-y-5" data-testid="panel-users-permissions">
      <div className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="eyebrow">Firma erişimi</p><h2 className="mt-1 text-lg font-semibold tracking-tight">Kullanıcılar ve Yetkiler</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Çalışan kaydını oluşturun, rolünü ve erişimini belirleyin. Bağlanmamış hesapların giriş e-postasını güncelleyip davet gönderebilirsiniz.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-md border border-border/80 bg-card px-3 py-2 text-xs text-muted-foreground"><UserRound className="size-3.5 text-primary" />{loading ? 'Çalışanlar yükleniyor' : `${employees.length} çalışan`}</div>
          <Button size="sm" onClick={() => { setShowCreate((value) => !value); setFormError(''); }} data-testid="button-add-employee"><UserPlus className="size-4" /> Yeni kullanıcı tanımla</Button>
        </div>
      </div>

      {createdNotice && <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-5 text-foreground" role="status" data-testid="status-create-result"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{createdNotice}</div>}

      {showCreate && (
        <section className="overflow-hidden rounded-lg border border-primary/25 bg-card shadow-sm" data-testid="form-create-employee">
          <header className="border-b border-border bg-muted/35 px-4 py-3 sm:px-5"><div className="flex items-center gap-2"><UserPlus className="size-4 text-primary" /><h3 className="text-sm font-semibold">Yeni çalışan kaydı</h3></div><p className="mt-1 text-xs leading-5 text-muted-foreground">Önce çalışan kaydı oluşturulur, ardından giriş daveti e-posta ile gönderilir. Şifreyi çalışan belirler.</p></header>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onCreate)} className="space-y-5 p-4 sm:p-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField control={form.control} name="branchId" render={({ field }) => <FormItem><FormLabel>Şube</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring" data-testid="select-new-employee-branch"><option value="">Şube seçin</option>{activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}</select></FormControl><FormMessage /></FormItem>} />
                <FormField control={form.control} name="employeeCode" render={({ field }) => <FormItem><FormLabel>Çalışan kodu</FormLabel><FormControl><Input {...field} placeholder="Örn. U-024" data-testid="input-new-employee-code" /></FormControl><FormMessage /></FormItem>} />
                <FormField control={form.control} name="loginEmail" render={({ field }) => <FormItem><FormLabel>Giriş e-posta adresi</FormLabel><FormControl><Input {...field} type="email" autoComplete="email" placeholder="ad@firma.com" data-testid="input-new-employee-email" /></FormControl><FormMessage /></FormItem>} />
                <FormField control={form.control} name="name" render={({ field }) => <FormItem><FormLabel>Ad</FormLabel><FormControl><Input {...field} autoComplete="given-name" data-testid="input-new-employee-name" /></FormControl><FormMessage /></FormItem>} />
                <FormField control={form.control} name="surname" render={({ field }) => <FormItem><FormLabel>Soyad</FormLabel><FormControl><Input {...field} autoComplete="family-name" data-testid="input-new-employee-surname" /></FormControl><FormMessage /></FormItem>} />
                <FormField control={form.control} name="role" render={({ field }) => <FormItem><FormLabel>Rol</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring" data-testid="select-new-employee-role">{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select></FormControl><p className="text-[11px] leading-4 text-muted-foreground">{roles.find((role) => role.value === selectedRole)?.description}</p><FormMessage /></FormItem>} />
              </div>
              <div><div className="mb-2 flex items-center justify-between gap-3"><div><p className="text-xs font-semibold">Menü izinleri</p><p className="mt-0.5 text-[10px] text-muted-foreground">Yönetici tüm menülere tam erişir. Diğer rollerin erişimini kısıtlayabilir; Kalite ve Sevkiyat erişimini ayrıca açabilirsiniz.</p></div><span className="rounded-full bg-primary/5 px-2.5 py-1 text-[10px] font-semibold text-primary">{roleLabel(selectedRole)}</span></div>
                <PermissionGrid role={selectedRole} permissions={formPermissions ?? {}} prefix="new-employee" onChange={(menuPermissions) => form.setValue('menuPermissions', menuPermissions, { shouldDirty: true, shouldValidate: true })} />
              </div>
              {activeBranches.length === 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="status-no-active-branches">Aktif şube bulunamadı. Çalışan oluşturmadan önce organizasyon ayarlarından bir şubeyi etkinleştirin.</p>}
              {formError && <p className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert" data-testid="error-create-employee"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{formError}</p>}
              <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => { setShowCreate(false); form.reset(initialValues); }} data-testid="button-cancel-create-employee">Vazgeç</Button>
                <Button type="submit" disabled={createEmployee.isPending || activeBranches.length === 0} data-testid="button-save-new-employee">{createEmployee.isPending ? <><RefreshCw className="size-3.5 animate-spin" /> Kaydediliyor</> : <><Mail className="size-3.5" /> Kaydet ve davet gönder</>}</Button>
              </div>
            </form>
          </Form>
        </section>
      )}

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <header className="flex items-center gap-2 border-b border-border bg-muted/35 px-4 py-3 sm:px-5"><ShieldCheck className="size-4 text-primary" /><div><h3 className="text-xs font-bold">Firma sahibi</h3><p className="text-[10px] text-muted-foreground">Sabit erişim · tüm menülerde görüntüleme ve düzenleme</p></div></header>
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5"><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">{isLoaded ? (user?.firstName?.slice(0, 1) || 'F').toUpperCase() : <span className="skeleton size-5 rounded-full" />}</div><div className="min-w-0 flex-1"><p className="text-sm font-semibold" data-testid="text-owner-name">{isLoaded ? ownerName : 'Kimlik bilgileri yükleniyor'}</p><p className="mt-1 break-all text-xs text-muted-foreground" data-testid="text-owner-email">{isLoaded ? ownerEmail : '—'}</p></div><span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/15 bg-primary/5 px-2.5 py-1 text-[10px] font-bold text-primary"><LockKeyhole className="size-3" /> Tam erişim</span></div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <header className="flex flex-col gap-1 border-b border-border bg-muted/35 px-4 py-3 sm:px-5"><h3 className="text-xs font-bold">Çalışan erişimleri</h3><p className="text-[10px] leading-4 text-muted-foreground">Rol, çalışan menülerindeki en yüksek erişim düzeyini belirler. Menü izinleri yalnızca bu düzeyi kısıtlayabilir.</p></header>
        {loading ? <div className="space-y-4 p-5" aria-label="Çalışanlar yükleniyor" data-testid="status-employees-loading">{[0, 1].map((item) => <div key={item} className="flex gap-4 border-b border-border/60 pb-4 last:border-0"><div className="skeleton size-10 rounded-lg" /><div className="flex-1 space-y-2"><div className="skeleton h-4 w-44 rounded" /><div className="skeleton h-3 w-full max-w-lg rounded" /><div className="skeleton h-8 w-full rounded" /></div></div>)}</div>
          : hasError ? <div className="grid justify-items-center gap-2 px-5 py-10 text-center" data-testid="status-employees-error"><AlertCircle className="size-7 text-amber-700" /><p className="text-sm font-semibold">Çalışan listesi yüklenemedi</p><p className="max-w-sm text-xs leading-5 text-muted-foreground">Bağlantıyı kontrol edip yeniden deneyin. Mevcut erişim ayarları etkilenmedi.</p><Button variant="outline" size="sm" onClick={retry} data-testid="button-retry-employees"><RefreshCw className="size-3.5" /> Yeniden dene</Button></div>
             : employees.length === 0 ? <div className="grid justify-items-center gap-2 px-5 py-10 text-center" data-testid="status-employees-empty"><div className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><UserRound className="size-5" /></div><p className="text-sm font-semibold">Henüz çalışan kaydı yok</p><p className="max-w-sm text-xs leading-5 text-muted-foreground">Yeni çalışan ekleyerek şube, rol ve menü erişimini belirleyin; giriş daveti e-posta ile iletilir.</p><Button size="sm" variant="outline" onClick={() => setShowCreate(true)} data-testid="button-empty-add-employee"><UserPlus className="size-3.5" /> İlk kullanıcıyı tanımla</Button></div>
              : <Accordion type="single" collapsible className="w-full" data-testid="list-employee-accordions">{employees.map((employee) => {
                const branch = branches.find((item) => item.id === employee.branchId);
                return <EmployeeAccessRow key={employee.id} employee={employee} branchName={employee.branchId ? (branch ? `${branch.code} · ${branch.name}` : 'Şube bilgisi bulunamadı') : 'Firma geneli'} saving={savingId === employee.id} inviting={invitingId === employee.id} invitationError={invitationErrors[employee.id] ?? ''} onSave={saveEmployee} onInvite={sendInvite} />;
              })}</Accordion>}
      </section>
      <p className="text-[10px] leading-4 text-muted-foreground">Davet e-postası Clerk tarafından gönderilir. Çalışan davet bağlantısından kendi şifresini oluşturur; geçici şifre kullanılmaz.</p>
    </div>
  );
}