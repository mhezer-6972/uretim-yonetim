import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  KeyRound,
  LockKeyhole,
  MailCheck,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import {
  getGetProjectAdminUserDirectoryQueryKey,
  getGetProjectAdminUsersQueryKey,
  useAssignProjectAdminUserAccess,
  useGetProjectAdminUserDirectory,
  useGetProjectAdminUsers,
  useRevokeProjectAdminUserAccess,
} from '@workspace/api-client-react';
import type {
  EmployeeMenuPermissions,
  EmployeeRole,
  GetProjectAdminUserDirectoryParams,
  ProjectAdminUserAccessInput,
  ProjectAdminUserDirectoryAccount,
  ProjectAdminUserMembership,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const permissionMenus = [
  { key: 'dashboard', label: 'Genel bakış', group: 'Çalışma alanı' },
  { key: 'orders', label: 'Siparişler', group: 'Çalışma alanı' },
  { key: 'planning', label: 'Planlama', group: 'Çalışma alanı' },
  { key: 'workOrders', label: 'İş emirleri', group: 'Çalışma alanı' },
  { key: 'operations', label: 'Operasyonlar', group: 'Çalışma alanı' },
  { key: 'quality', label: 'Kalite', group: 'Çalışma alanı' },
  { key: 'shipments', label: 'Sevkiyatlar', group: 'Çalışma alanı' },
  { key: 'recipes', label: 'Reçeteler', group: 'Tanımlar ve kayıtlar' },
  { key: 'mrpRecipes', label: 'MRP reçeteleri', group: 'Tanımlar ve kayıtlar' },
  { key: 'definitions', label: 'Tanımlar', group: 'Tanımlar ve kayıtlar' },
  { key: 'accounts', label: 'Cari hesaplar', group: 'Tanımlar ve kayıtlar' },
  { key: 'stock', label: 'Stok', group: 'Tanımlar ve kayıtlar' },
  { key: 'invoices', label: 'Faturalar', group: 'Tanımlar ve kayıtlar' },
  { key: 'organization', label: 'Organizasyon', group: 'Yönetim' },
  { key: 'reports', label: 'Raporlar', group: 'Yönetim' },
  { key: 'settings', label: 'Ayarlar', group: 'Yönetim' },
] as const;

type MenuKey = (typeof permissionMenus)[number]['key'];
type AccessFormValues = {
  companyId: string;
  branchId: string;
  employeeCode: string;
  name: string;
  surname: string;
  role: EmployeeRole;
  menuPermissions: Record<MenuKey, { view: boolean; edit: boolean }>;
};

const schema = z.object({
  companyId: z.string().min(1, 'Şirket seçin.'),
  branchId: z.string(),
  employeeCode: z.string().trim().min(1, 'Çalışan kodu gerekli.').max(40, 'En fazla 40 karakter.'),
  name: z.string().trim().min(1, 'Ad gerekli.').max(100, 'En fazla 100 karakter.'),
  surname: z.string().trim().min(1, 'Soyad gerekli.').max(100, 'En fazla 100 karakter.'),
  role: z.enum(['admin', 'planner', 'operator', 'viewer']),
  menuPermissions: z.record(z.object({ view: z.boolean(), edit: z.boolean() })),
});

function getApiErrorMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('data' in error)) return null;
  const data = error.data;
  if (typeof data !== 'object' || data === null || !('error' in data)) return null;
  return typeof data.error === 'string' && data.error.trim() ? data.error : null;
}

function emptyPermissions(): AccessFormValues['menuPermissions'] {
  return Object.fromEntries(permissionMenus.map(({ key }) => [key, { view: false, edit: false }])) as AccessFormValues['menuPermissions'];
}

function permissionsForRole(role: EmployeeRole): AccessFormValues['menuPermissions'] {
  const permissions = emptyPermissions();
  const viewMenus: MenuKey[] = role === 'admin'
    ? permissionMenus.map(({ key }) => key)
    : role === 'planner'
      ? ['dashboard', 'planning', 'workOrders', 'operations', 'recipes', 'mrpRecipes', 'stock']
      : role === 'operator'
        ? ['dashboard', 'workOrders', 'operations', 'stock']
        : ['dashboard', 'workOrders', 'operations', 'stock'];
  const editMenus: MenuKey[] = role === 'admin'
    ? permissionMenus.map(({ key }) => key)
    : role === 'planner'
      ? ['planning', 'workOrders']
      : role === 'operator'
        ? ['operations']
        : [];
  viewMenus.forEach((key) => { permissions[key].view = true; });
  editMenus.forEach((key) => { permissions[key] = { view: true, edit: true }; });
  return permissions;
}

function fromMembership(membership: ProjectAdminUserMembership): Partial<AccessFormValues> {
  const menuPermissions = emptyPermissions();
  permissionMenus.forEach(({ key }) => {
    const existing = membership.menuPermissions[key];
    menuPermissions[key] = {
      view: Boolean(existing?.view),
      edit: Boolean(existing?.edit),
    };
  });
  return {
    companyId: membership.companyId,
    branchId: membership.branchId ?? '',
    employeeCode: membership.employeeCode,
    name: membership.name,
    surname: membership.surname,
    role: membership.role,
    menuPermissions,
  };
}

function membershipScope(membership: ProjectAdminUserMembership): string {
  return membership.branchName
    ? `${membership.companyName} · ${membership.branchName}`
    : `${membership.companyName} · Şirket genelinde`;
}

function roleLabel(role: EmployeeRole): string {
  return {
    admin: 'Şirket yöneticisi',
    planner: 'Planlama',
    operator: 'Operasyon',
    viewer: 'Görüntüleyici',
  }[role];
}

function userInitials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase('tr-TR') || '—';
}

export default function UserAccessPage() {
  const client = useQueryClient();
  const [environment, setEnvironment] = useState<'test' | 'live'>('test');
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryOffset, setDirectoryOffset] = useState(0);
  const [roleFilter, setRoleFilter] = useState<'all' | EmployeeRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'unassigned' | 'blocked'>('all');
  const [showEditor, setShowEditor] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [savedMembership, setSavedMembership] = useState<ProjectAdminUserMembership | null>(null);
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<{ membership: ProjectAdminUserMembership; environment: 'test' | 'live' } | null>(null);
  const [revokeError, setRevokeError] = useState('');
  const directoryParams = useMemo<GetProjectAdminUserDirectoryParams>(() => ({
    environment,
    query: directoryQuery || undefined,
    limit: 50,
    offset: directoryOffset,
  }), [environment, directoryQuery, directoryOffset]);
  const directory = useGetProjectAdminUserDirectory(directoryParams, {
    query: {
      enabled: true,
      queryKey: getGetProjectAdminUserDirectoryQueryKey(directoryParams),
      retry: false,
    },
  });
  const lookupParams = useMemo(() => ({ environment, email: submittedEmail }), [environment, submittedEmail]);
  const lookup = useGetProjectAdminUsers(lookupParams, {
    query: {
      enabled: Boolean(submittedEmail),
      queryKey: getGetProjectAdminUsersQueryKey(lookupParams),
      retry: false,
    },
  });
  const assignAccess = useAssignProjectAdminUserAccess();
  const revokeAccess = useRevokeProjectAdminUserAccess();
  const form = useForm<AccessFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      companyId: '',
      branchId: '',
      employeeCode: '',
      name: '',
      surname: '',
      role: 'viewer',
      menuPermissions: permissionsForRole('viewer'),
    },
    mode: 'onSubmit',
  });

  const selectedCompanyId = form.watch('companyId');
  const selectedRole = form.watch('role');
  const permissions = form.watch('menuPermissions');
  const selectedCompany = lookup.data?.companies.find((company) => company.id === selectedCompanyId);
  const account = lookup.data?.account;
  const canAssign = Boolean(account?.emailVerified && account.userId && lookup.data);
  const directoryAccounts = directory.data?.accounts ?? [];
  const visibleLinkedCount = directoryAccounts.filter((entry) => entry.memberships.length > 0).length;
  const visibleVerifiedCount = directoryAccounts.filter((entry) => entry.emailVerified).length;
  const filteredAccounts = useMemo(() => directoryAccounts.filter((entry) => {
    const roleMatches = roleFilter === 'all' || entry.memberships.some((membership) => membership.role === roleFilter);
    const statusMatches = statusFilter === 'all' ||
      (statusFilter === 'blocked' && entry.blocked) ||
      (statusFilter === 'unassigned' && entry.memberships.length === 0) ||
      ((statusFilter === 'active' || statusFilter === 'inactive') &&
        entry.memberships.some((membership) => membership.status === statusFilter));
    return roleMatches && statusMatches;
  }), [directoryAccounts, roleFilter, statusFilter]);
  const pageNumber = Math.floor(directoryOffset / 50) + 1;
  const pageCount = Math.max(1, Math.ceil((directory.data?.totalCount ?? 0) / 50));

  const openAccountEditor = (entry: ProjectAdminUserDirectoryAccount) => {
    if (!entry.email) return;
    setEmailInput(entry.email);
    setShowEditor(true);
    setFormError('');
    setNotice('');
    setSavedMembership(null);
    if (entry.email === submittedEmail) {
      void lookup.refetch();
    } else {
      setSubmittedEmail(entry.email);
    }
  };

  useEffect(() => {
    if (!lookup.data || !submittedEmail) return;
    setSavedMembership(null);
    if (lookup.data.memberships.length === 1) {
      const onlyMembership = lookup.data.memberships[0];
      form.reset({ ...form.getValues(), ...fromMembership(onlyMembership) });
      setEditingEmployeeId(onlyMembership.employeeId);
    } else if (lookup.data.memberships.length === 0) {
      form.reset({
        companyId: '',
        branchId: '',
        employeeCode: '',
        name: account?.name ?? '',
        surname: '',
        role: 'viewer',
        menuPermissions: permissionsForRole('viewer'),
      });
      setEditingEmployeeId(null);
    } else {
      form.reset({
        companyId: '',
        branchId: '',
        employeeCode: '',
        name: account?.name ?? '',
        surname: '',
        role: 'viewer',
        menuPermissions: permissionsForRole('viewer'),
      });
      setEditingEmployeeId(null);
    }
  // Deliberately initialize the form only when a new lookup response is received.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookup.data, submittedEmail]);

  const onLookup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = emailInput.trim();
    setNotice('');
    setFormError('');
    setSavedMembership(null);
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setFormError('Geçerli bir e-posta adresi girin.');
      return;
    }
    if (normalized === submittedEmail) {
      void lookup.refetch();
    } else {
      setSubmittedEmail(normalized);
    }
  };

  const chooseMembership = (membership: ProjectAdminUserMembership) => {
    form.reset({ ...form.getValues(), ...fromMembership(membership) });
    setEditingEmployeeId(membership.employeeId);
    setNotice(`Düzenleme formu ${membership.employeeCode} çalışan kaydıyla dolduruldu.`);
    setFormError('');
  };

  const changeRole = (role: EmployeeRole) => {
    form.setValue('role', role, { shouldDirty: true });
    form.setValue('menuPermissions', permissionsForRole(role), { shouldDirty: true });
  };

  const submitAssignment = form.handleSubmit((values) => {
    if (!account) {
      setFormError('Önce Clerk hesabını e-posta ile arayın.');
      return;
    }
    if (!account.emailVerified) {
      setFormError('E-posta adresi doğrulanmadan FVYS erişimi verilemez.');
      return;
    }
    const payload: ProjectAdminUserAccessInput = {
      environment,
      userId: account.userId,
      email: account.email,
      companyId: values.companyId,
      branchId: values.branchId || null,
      employeeCode: values.employeeCode.trim(),
      name: values.name.trim(),
      surname: values.surname.trim(),
      role: values.role,
      menuPermissions: values.menuPermissions as EmployeeMenuPermissions,
    };
    setFormError('');
    setNotice('');
    assignAccess.mutate({ data: payload }, {
      onSuccess: async (result) => {
        setSavedMembership(result.membership);
        setEditingEmployeeId(result.membership.employeeId);
        setNotice('FVYS çalışan erişimi kaydedildi.');
        await client.invalidateQueries({
          queryKey: getGetProjectAdminUsersQueryKey({ environment, email: submittedEmail }),
        });
        await client.invalidateQueries({
          queryKey: getGetProjectAdminUserDirectoryQueryKey(directoryParams),
        });
      },
      onError: (error) => setFormError(
        getApiErrorMessage(error) ??
          'Erişim kaydedilemedi. Kök yönetici yetkisini, hesabı ve seçilen ortamı kontrol edin.',
      ),
    });
  });

  const confirmRevokeAccess = () => {
    if (!revokeTarget || revokeAccess.isPending) return;
    const target = revokeTarget;
    setRevokeError('');
    revokeAccess.mutate({
      data: {
        environment: target.environment,
        employeeId: target.membership.employeeId,
      },
    }, {
      onSuccess: async () => {
        if (editingEmployeeId === target.membership.employeeId) {
          setEditingEmployeeId(null);
          setSavedMembership(null);
        }
        setNotice(
          `${target.membership.name} ${target.membership.surname} için ${target.environment === 'live' ? 'Canlı' : 'Test'} FVYS erişimi kaldırıldı. Çalışan kaydı ve Clerk hesabı korunuyor.`,
        );
        setRevokeTarget(null);
        await client.invalidateQueries({
          queryKey: getGetProjectAdminUsersQueryKey({
            environment: target.environment,
            email: submittedEmail,
          }),
        });
        await client.invalidateQueries({
          queryKey: getGetProjectAdminUserDirectoryQueryKey({ environment: target.environment }),
        });
      },
      onError: (error) => setRevokeError(
        getApiErrorMessage(error) ??
          'FVYS erişimi kaldırılamadı. Kök yönetici yetkisini ve seçili ortamı kontrol edin.',
      ),
    });
  };

  const menuGroups = useMemo(() => {
    return [...new Set(permissionMenus.map(({ group }) => group))].map((group) => ({
      group,
      items: permissionMenus.filter((item) => item.group === group),
    }));
  }, []);
  const memberships = lookup.data?.memberships ?? [];
  const shownMemberships = savedMembership
    ? [savedMembership, ...memberships.filter((item) => item.employeeId !== savedMembership.employeeId)]
    : memberships;
  const verified = account?.emailVerified === true;
  const environmentLabel = environment === 'live' ? 'Canlı' : 'Test';

  return (
    <section className="user-access-page" data-testid="page-user-access">
      <style>{`
        .ua-layout{display:grid;grid-template-columns:minmax(0,1.04fr) minmax(330px,.96fr);gap:16px;align-items:start}
        .ua-editor-dialog{width:calc(100vw - 32px);max-width:min(1220px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow-y:auto;padding:20px;border:1px solid #dce7e2;border-radius:14px;background:#f8fbf9;color:#35565a;box-shadow:0 24px 80px #102d2c35}
        .ua-editor-dialog-header{padding:2px 38px 14px 2px;border-bottom:1px solid #e3ebe7}
        .ua-editor-dialog-title{color:#26494c;font:700 18px Manrope,sans-serif}
        .ua-editor-dialog-description{margin-top:6px;color:#718481;font-size:11px;line-height:1.55}
        .ua-editor-dialog .ua-layout{margin-top:16px}
        .ua-card{overflow:hidden;border:1px solid #dce7e2;border-radius:10px;background:#fff;box-shadow:0 2px 7px #183c3808}
        .ua-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:16px 18px 14px;border-bottom:1px solid #edf1ef}
        .ua-title{margin:0;color:#25434a;font:700 14px Manrope,sans-serif}
        .ua-sub{margin:5px 0 0;color:#879997;font-size:10px;line-height:1.55}
        .ua-section{padding:16px 18px;border-bottom:1px solid #edf1ef}
        .ua-section:last-child{border-bottom:0}
        .ua-label{display:block;margin-bottom:6px;color:#617b79;font-size:10px;font-weight:700}
        .ua-input,.ua-select{width:100%;min-height:38px;padding:0 11px;border:1px solid #dce7e2;border-radius:7px;background:#fff;color:#35565a;font-size:11px}
        .ua-input::placeholder{color:#9aaba9}
        .ua-control-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:9px}
        .ua-env{display:flex;gap:5px;padding:4px;border:1px solid #e1eae6;border-radius:8px;background:#f6faf8}
        .ua-env button{min-height:28px;padding:0 11px;border:0;border-radius:5px;background:transparent;color:#6d8581;font-size:10px;font-weight:700;cursor:pointer}
        .ua-env button[aria-pressed="true"]{background:#dcefe8;color:#175852}
        .ua-facts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
        .ua-fact{padding:10px 11px;border:1px solid #e8efec;border-radius:7px;background:#f8fbf9}
        .ua-fact span{display:block;color:#91a09f;font-size:9px}
        .ua-fact strong{display:block;margin-top:4px;color:#37595a;font-size:11px;overflow-wrap:anywhere}
        .ua-callout{display:flex;gap:10px;padding:12px;border:1px solid #eadcc3;border-radius:8px;background:#fcf6eb;color:#765a35;font-size:10px;line-height:1.55}
        .ua-callout.positive{border-color:#cce3d8;background:#edf7f1;color:#3b715e}
        .ua-callout.critical{border-color:#eed4d1;background:#fff7f5;color:#994b43}
        .ua-callout strong{display:block;margin-bottom:3px;font-size:10px}
        .ua-callout svg{flex:none;margin-top:1px}
        .ua-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .ua-field{min-width:0}
        .ua-field-wide{grid-column:1/-1}
        .ua-field-error{margin-top:4px;color:#a44b45;font-size:9px}
        .ua-permission-head,.ua-permission-row{display:grid;grid-template-columns:minmax(110px,1fr) 58px 58px;align-items:center;gap:8px}
        .ua-permission-head{padding:8px 0;color:#91a09f;font-size:9px;font-weight:700}
        .ua-permission-row{min-height:34px;border-top:1px solid #f0f3f1;color:#526e6c;font-size:10px}
        .ua-permission-row input{accent-color:#176e68;width:14px;height:14px}
        .ua-permission-row label{display:flex;align-items:center;justify-content:center;gap:5px;cursor:pointer}
        .ua-group-title{margin:12px 0 3px;color:#64827b;font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
        .ua-group-title:first-child{margin-top:0}
        .ua-membership{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:13px 0;border-bottom:1px solid #edf1ef}
        .ua-membership:last-child{border-bottom:0}
        .ua-member-name{color:#36565a;font-size:11px;font-weight:700}
        .ua-member-meta{margin-top:4px;color:#8b9b99;font-size:9px;line-height:1.5}
        .ua-member-status{display:inline-flex;align-items:center;gap:5px;margin-top:6px;color:#438467;font-size:9px;font-weight:700}
        .ua-member-status.inactive{color:#9c7136}
        .ua-empty{display:grid;place-items:center;min-height:132px;padding:20px;text-align:center;color:#829493;font-size:10px;line-height:1.6}
        .ua-empty strong{display:block;margin-bottom:5px;color:#38535a;font-size:11px}
        .ua-section-title{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
        .ua-section-title strong{color:#35565a;font-size:11px}
        .ua-count{padding:4px 7px;border-radius:5px;background:#edf5f1;color:#438467;font-size:9px;font-weight:700}
        .ua-security{display:grid;gap:9px;margin-top:12px}
        .ua-security-item{display:flex;align-items:flex-start;gap:8px;color:#718784;font-size:9px;line-height:1.55}
        .ua-security-item svg{flex:none;color:#4e8a78}
        .ua-result{margin:12px 18px 0;padding:10px 12px;border:1px solid #cce3d8;border-radius:7px;background:#edf7f1;color:#3b715e;font-size:10px}
        .ua-footnote{padding:12px 18px;border-top:1px solid #edf1ef;color:#899a98;font-size:9px;line-height:1.6}
        .ud-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin:16px 0}
        .ud-stat{min-height:91px;padding:13px 15px;border:1px solid #dce7e2;border-radius:9px;background:#fff;box-shadow:0 2px 7px #183c3808}
        .ud-stat-top{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#788e8a;font-size:9px;font-weight:700}
        .ud-stat-icon{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;background:#eaf4ef;color:#36786b}
        .ud-stat-value{margin-top:8px;color:#203d43;font:700 22px Manrope,sans-serif;letter-spacing:-.6px}
        .ud-stat-note{margin-top:2px;color:#96a5a3;font-size:9px}
        .ud-directory{border:1px solid #dce7e2;border-radius:10px;background:#fff;box-shadow:0 2px 7px #183c3808;overflow:hidden}
        .ud-head{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:15px 17px;border-bottom:1px solid #edf1ef}
        .ud-head h2{margin:0;color:#25434a;font:700 13px Manrope,sans-serif}
        .ud-head p{margin:4px 0 0;color:#91a09f;font-size:9px}
        .ud-toolbar{display:grid;grid-template-columns:minmax(220px,1fr) 150px 150px auto;gap:9px;align-items:center;padding:12px 17px;border-bottom:1px solid #edf1ef}
        .ud-search{display:flex;align-items:center;gap:8px;min-width:0;height:36px;padding:0 10px;border:1px solid #dce7e2;border-radius:7px;background:#f8fbf9;color:#829493}
        .ud-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:#35565a;font-size:10px}
        .ud-filter{height:36px;padding:0 9px;border:1px solid #dce7e2;border-radius:7px;background:#fff;color:#526d6b;font-size:10px}
        .ud-env-switch{display:flex;gap:4px;padding:4px;border:1px solid #e1eae6;border-radius:8px;background:#f6faf8}
        .ud-env-switch button{min-height:27px;padding:0 9px;border:0;border-radius:5px;background:transparent;color:#6d8581;font-size:9px;font-weight:700;cursor:pointer}
        .ud-env-switch button[aria-pressed="true"]{background:#dcefe8;color:#175852}
        .ud-table-wrap{overflow-x:auto}
        .ud-table{width:100%;border-collapse:collapse;text-align:left}
        .ud-table th{padding:10px 14px;border-bottom:1px solid #e9efec;color:#849693;font-size:8px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;white-space:nowrap}
        .ud-table td{padding:12px 14px;border-bottom:1px solid #edf1ef;color:#526d6b;font-size:10px;vertical-align:middle}
        .ud-table tbody tr:last-child td{border-bottom:0}
        .ud-person{display:flex;align-items:center;gap:9px;min-width:205px}
        .ud-avatar{display:grid;place-items:center;width:31px;height:31px;flex:none;border-radius:8px;background:#e3f0ea;color:#347368;font:700 10px Manrope,sans-serif}
        .ud-person strong{display:block;color:#38535a;font-size:10px}
        .ud-person small{display:block;margin-top:3px;color:#8c9d99;font-size:9px;overflow-wrap:anywhere}
        .ud-role-list{display:flex;flex-wrap:wrap;gap:4px;max-width:190px}
        .ud-role{padding:4px 6px;border-radius:4px;background:#edf5f1;color:#47806d;font-size:8px;font-weight:700;white-space:nowrap}
        .ud-scope{max-width:220px;color:#667f7d;font-size:9px;line-height:1.55}
        .ud-state{display:inline-flex;align-items:center;gap:5px;padding:5px 7px;border-radius:5px;background:#edf7f1;color:#438467;font-size:8px;font-weight:800;white-space:nowrap}
        .ud-state:before{width:5px;height:5px;border-radius:50%;background:currentColor;content:""}
        .ud-state.warn{background:#fbf3e6;color:#9c7136}
        .ud-state.muted{background:#f0f3f2;color:#718481}
        .ud-pager{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 17px;border-top:1px solid #edf1ef;color:#899a98;font-size:9px}
        .ud-pager-actions{display:flex;gap:6px}
        .ud-direct{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 17px;border-top:1px solid #edf1ef;background:#f8fbf9}
        .ud-direct span{color:#809390;font-size:9px;line-height:1.5}
        .ud-statebox{display:grid;place-items:center;min-height:155px;padding:24px;text-align:center;color:#829493;font-size:10px;line-height:1.6}
        .ud-statebox strong{display:block;margin-bottom:5px;color:#38535a;font-size:11px}
        .ua-revoke-dialog{max-width:440px;border:1px solid #ead4d1;border-radius:12px;background:#fff;padding:22px;color:#35565a;box-shadow:0 22px 70px #102d2c30}
        .ua-revoke-dialog [data-alert-dialog-title]{font:700 15px Manrope,sans-serif}
        .ua-revoke-dialog [data-alert-dialog-description]{margin-top:8px;color:#6f8582;font-size:11px;line-height:1.65}
        .ua-revoke-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
        .ua-revoke-button{border-color:#eed4d1;color:#a34942}
        .ua-revoke-button:hover{background:#fff7f5}
        @media(max-width:900px){.ud-toolbar{grid-template-columns:minmax(180px,1fr) 140px 140px}.ud-toolbar .ud-env-switch{grid-column:1/-1;grid-row:1;justify-self:start}}
        @media(max-width:700px){.ud-summary{grid-template-columns:1fr 1fr}.ud-toolbar{grid-template-columns:1fr 1fr}.ud-search{grid-column:1/-1}.ud-toolbar .ud-env-switch{grid-column:1/-1;grid-row:auto}.ud-table{min-width:760px}}
        @media(max-width:460px){.ud-head{align-items:flex-start;flex-direction:column}.ud-summary{gap:7px}.ud-stat{min-height:82px;padding:11px}.ud-stat-value{font-size:19px}.ud-toolbar{padding:11px}.ud-pager{align-items:flex-start;flex-direction:column}.ud-direct{align-items:flex-start;flex-direction:column}}
        @media(max-width:900px){.ua-layout{grid-template-columns:1fr}}
        @media(max-width:560px){.ua-control-row{grid-template-columns:1fr}.ua-env{width:max-content}.ua-form-grid{grid-template-columns:1fr}.ua-field-wide{grid-column:auto}.ua-facts{grid-template-columns:1fr}.ua-card-head{padding:14px}.ua-section{padding:14px}.ua-permission-head,.ua-permission-row{grid-template-columns:minmax(90px,1fr) 52px 52px}}
      `}</style>

      <div className="pc-heading">
        <div>
          <div className="pc-eyebrow">Kök yönetici · FVYS erişimi</div>
          <h1>Kullanıcı yönetimi</h1>
          <p>Clerk hesaplarını Test veya Canlı FVYS veritabanındaki çalışan erişimleriyle eşleştirin.</p>
        </div>
        <span className="pc-pill"><Shield size={13} /> Sunucu tarafında yetkilendirilir</span>
      </div>

      <div className="pc-banner" data-testid="notice-access-boundary">
        <span className="pc-banner-icon"><LockKeyhole size={17} /></span>
        <div className="pc-banner-copy">
          <strong>FVYS çalışan izinleri, proje yöneticisi erişiminden ayrıdır</strong>
          <span>Buradaki rol ve menü izinleri yalnızca seçilen şirket/şube çalışan kaydını etkiler; proje kontrol paneli yetkisi vermez. Giriş ve parola yönetimi Clerk’te kalır.</span>
        </div>
      </div>

      <div className="ud-summary" aria-label="Kullanıcı özeti" data-testid="user-directory-summary">
        <div className="ud-stat" data-testid="stat-directory-total">
          <div className="ud-stat-top"><span>Clerk hesabı · tüm eşleşmeler</span><span className="ud-stat-icon"><UsersRound size={14} /></span></div>
          <div className="ud-stat-value">{directory.isLoading ? '—' : directory.data?.totalCount ?? 0}</div>
          <div className="ud-stat-note">Sunucunun arama için döndürdüğü toplam</div>
        </div>
        <div className="ud-stat" data-testid="stat-directory-visible">
          <div className="ud-stat-top"><span>Görünen hesap</span><span className="ud-stat-icon"><UserRound size={14} /></span></div>
          <div className="ud-stat-value">{directory.isLoading ? '—' : directoryAccounts.length}</div>
          <div className="ud-stat-note">Bu 50 kayıtlık sayfa</div>
        </div>
        <div className="ud-stat" data-testid="stat-directory-linked">
          <div className="ud-stat-top"><span>FVYS erişimi olan</span><span className="ud-stat-icon"><Building2 size={14} /></span></div>
          <div className="ud-stat-value">{directory.isLoading ? '—' : visibleLinkedCount}</div>
          <div className="ud-stat-note">Yalnızca görünen sayfadaki hesaplar</div>
        </div>
        <div className="ud-stat" data-testid="stat-directory-verified">
          <div className="ud-stat-top"><span>E-postası doğrulanmış</span><span className="ud-stat-icon"><UserCheck size={14} /></span></div>
          <div className="ud-stat-value">{directory.isLoading ? '—' : visibleVerifiedCount}</div>
          <div className="ud-stat-note">Yalnızca görünen sayfadaki hesaplar</div>
        </div>
      </div>

      <section className="ud-directory" aria-labelledby="user-directory-title" data-testid="panel-user-directory">
        <div className="ud-head">
          <div>
            <h2 id="user-directory-title">Kayıtlı kullanıcılar</h2>
            <p>Mevcut Clerk kimlik ortamındaki kayıtlı hesaplar, seçili Test/Canlı FVYS veritabanındaki erişimlerle eşleştirilir.</p>
          </div>
          <div className="ud-env-switch" role="group" aria-label="FVYS veritabanı ortamı" data-testid="select-directory-environment">
            <button type="button" aria-pressed={environment === 'test'} onClick={() => { setEnvironment('test'); setDirectoryOffset(0); setNotice(''); setSavedMembership(null); }} data-testid="button-directory-environment-test"><Database size={11} /> Test</button>
            <button type="button" aria-pressed={environment === 'live'} onClick={() => { setEnvironment('live'); setDirectoryOffset(0); setNotice(''); setSavedMembership(null); }} data-testid="button-directory-environment-live"><Database size={11} /> Canlı</button>
          </div>
        </div>
        <form className="ud-toolbar" onSubmit={(event) => { event.preventDefault(); setDirectoryOffset(0); setDirectoryQuery(directorySearch.trim()); }} data-testid="form-directory-search">
          <label className="ud-search">
            <Search size={14} aria-hidden="true" />
            <input value={directorySearch} onChange={(event) => setDirectorySearch(event.target.value)} placeholder="Ad veya e-posta ara" aria-label="Ad veya e-posta ara" data-testid="input-directory-search" />
          </label>
          <select className="ud-filter" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as typeof roleFilter)} aria-label="FVYS rol filtresi" data-testid="filter-directory-role">
            <option value="all">Tüm roller</option>
            <option value="admin">Şirket yöneticisi</option>
            <option value="planner">Planlama</option>
            <option value="operator">Operasyon</option>
            <option value="viewer">Görüntüleyici</option>
          </select>
          <select className="ud-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Kullanıcı durumu filtresi" data-testid="filter-directory-status">
            <option value="all">Tüm durumlar</option>
            <option value="active">Etkin erişim</option>
            <option value="inactive">Etkin değil</option>
            <option value="unassigned">FVYS erişimi yok</option>
            <option value="blocked">Clerk engelli</option>
          </select>
          <button className="pc-button primary" type="submit" data-testid="button-directory-search">Ara</button>
        </form>

        {directory.isLoading ? (
          <div aria-label="Kullanıcılar yükleniyor" data-testid="state-directory-loading">
            {[0, 1, 2, 3, 4].map((item) => <div className="pc-skeleton" key={item} />)}
          </div>
        ) : directory.isError ? (
          <div className="ud-statebox" role="alert" data-testid="state-directory-error"><div><strong>Kullanıcı dizini yüklenemedi</strong>Bağlantıyı ve kök yönetici yetkisini kontrol edin.<div style={{ marginTop: 10 }}><button className="pc-button" type="button" onClick={() => void directory.refetch()} data-testid="button-retry-directory">Yeniden dene</button></div></div></div>
        ) : directory.isFetching ? (
          <div aria-label="Kullanıcılar güncelleniyor" data-testid="state-directory-refreshing"><div className="pc-skeleton" /><div className="pc-skeleton" /></div>
        ) : directory.data?.accounts.length === 0 ? (
          <div className="ud-statebox" data-testid="state-directory-empty"><div><strong>Eşleşen kayıtlı Clerk hesabı yok</strong>Arama ifadesini değiştirin. Yeni bir FVYS erişimi için kullanıcının önce Clerk ortamında hesabı bulunmalıdır; bu ekran oturum açma bilgisi oluşturmaz.</div></div>
        ) : filteredAccounts.length === 0 ? (
          <div className="ud-statebox" data-testid="state-directory-filter-empty"><div><strong>Filtrelerle eşleşen hesap yok</strong>FVYS rolü veya durum filtresini değiştirin.</div></div>
        ) : (
          <div className="ud-table-wrap">
            <table className="ud-table" data-testid="table-user-directory">
              <thead><tr><th>Kullanıcı</th><th>FVYS rolü</th><th>Şirket / kapsam</th><th>Durum</th><th>İşlem</th></tr></thead>
              <tbody>
                {filteredAccounts.map((entry) => {
                  const roles = [...new Set(entry.memberships.map((membership) => membership.role))];
                  const scopes = entry.memberships.map(membershipScope);
                  const statusText = entry.blocked
                    ? 'Clerk engelli'
                    : entry.memberships.some((membership) => membership.status === 'active')
                      ? 'Etkin erişim'
                      : entry.memberships.length
                        ? 'Etkin değil'
                        : 'FVYS erişimi yok';
                  const statusClass = entry.blocked || (entry.memberships.length > 0 && !entry.memberships.some((membership) => membership.status === 'active'))
                    ? 'warn'
                    : entry.memberships.length === 0 ? 'muted' : '';
                  return <tr key={entry.userId} data-testid={`row-directory-user-${entry.userId}`}>
                    <td>
                      <div className="ud-person">
                        <span className="ud-avatar">{userInitials(entry.name)}</span>
                        <span><strong data-testid={`text-directory-name-${entry.userId}`}>{entry.name || 'İsim belirtilmemiş'}</strong>
                          <small data-testid={`text-directory-email-${entry.userId}`}>{entry.email ?? 'E-posta adresi yok'}</small></span>
                      </div>
                    </td>
                    <td>
                      {roles.length ? <div className="ud-role-list" data-testid={`text-directory-roles-${entry.userId}`}>{roles.map((role) => <span className="ud-role" key={role}>{roleLabel(role)}</span>)}</div> : <span className="ua-member-meta">Atanmamış</span>}
                    </td>
                    <td><div className="ud-scope" data-testid={`text-directory-scope-${entry.userId}`}>{scopes.length ? [...new Set(scopes)].join(' · ') : 'Henüz şirket kapsamı yok'}</div></td>
                    <td><span className={`ud-state ${statusClass}`} data-testid={`status-directory-user-${entry.userId}`}>{statusText}</span></td>
                    <td>
                      <button className="pc-button" type="button" disabled={!entry.email} onClick={() => openAccountEditor(entry)} data-testid={`button-manage-directory-user-${entry.userId}`}>
                        {entry.email ? 'Erişimi yönet' : 'E-posta yok'}
                      </button>
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="ud-pager" data-testid="directory-pagination">
          <span data-testid="text-directory-page-count">{directory.data
            ? `${directory.data.totalCount === 0 ? 0 : directoryOffset + 1}–${Math.min(directoryOffset + directoryAccounts.length, directory.data.totalCount)} / ${directory.data.totalCount} hesap · sayfa ${pageNumber} / ${pageCount}`
            : 'Dizin sayfası yükleniyor'}</span>
          <div className="ud-pager-actions">
            <button className="pc-button" type="button" disabled={directoryOffset <= 0 || directory.isFetching} onClick={() => setDirectoryOffset((offset) => Math.max(0, offset - 50))} data-testid="button-directory-previous"><ChevronLeft size={13} /> Önceki</button>
            <button className="pc-button" type="button" disabled={!directory.data || directoryOffset + 50 >= directory.data.totalCount || directory.isFetching} onClick={() => setDirectoryOffset((offset) => offset + 50)} data-testid="button-directory-next">Sonraki <ChevronRight size={13} /></button>
          </div>
        </div>
        <div className="ud-direct">
          <span>Yeni FVYS erişimi, yalnızca geçerli Clerk ortamında zaten kayıtlı bir hesaba verilebilir. Bu ekran Clerk hesabı veya parola oluşturmaz.</span>
          <button className="pc-button" type="button" onClick={() => { setShowEditor(true); setEmailInput(''); setSubmittedEmail(''); setFormError(''); setNotice(''); }} data-testid="button-direct-email-lookup">E-posta ile doğrudan ara</button>
        </div>
      </section>

      <Dialog open={showEditor} onOpenChange={setShowEditor}>
       <DialogContent className="ua-editor-dialog" data-testid="panel-user-access-editor">
        <DialogHeader className="ua-editor-dialog-header">
          <DialogTitle className="ua-editor-dialog-title">FVYS erişimini yönet</DialogTitle>
          <DialogDescription className="ua-editor-dialog-description">Clerk hesabını doğrulayın, ardından seçili Test veya Canlı veritabanında çalışan erişimini düzenleyin.</DialogDescription>
        </DialogHeader>
        <div className="ua-layout" id="user-access-editor">
        <div className="ua-card">
          <div className="ua-card-head">
            <div><h2 className="ua-title">1. Clerk hesabını doğrulayın</h2><p className="ua-sub">Tam e-posta adresiyle açık arama yapın. Geniş kullanıcı listesi yüklenmez.</p></div>
            <span className="pc-env-logo"><UserRound size={15} /></span>
          </div>
          <div className="ua-section">
            <form onSubmit={onLookup} data-testid="form-user-lookup">
              <div className="ua-label">Hedef veritabanı</div>
              <div className="ua-control-row">
                <div className="ua-env" role="group" aria-label="FVYS veritabanı ortamı" data-testid="select-user-environment">
                  <button type="button" aria-pressed={environment === 'test'} onClick={() => { setEnvironment('test'); setNotice(''); setSavedMembership(null); }} data-testid="button-environment-test"><Database size={12} /> Test</button>
                  <button type="button" aria-pressed={environment === 'live'} onClick={() => { setEnvironment('live'); setNotice(''); setSavedMembership(null); }} data-testid="button-environment-live"><Database size={12} /> Canlı</button>
                </div>
              </div>
              <p className="ua-sub" style={{ marginTop: 7 }}>Bu seçim yalnızca FVYS veritabanını belirler; Clerk hesabı geçerli Clerk ortamında aranır ve değişmez.</p>
              <div style={{ marginTop: 14 }}>
                <label className="ua-label" htmlFor="lookup-email">Clerk e-posta adresi</label>
                <div className="ua-control-row">
                  <input id="lookup-email" className="ua-input" type="email" autoComplete="off" placeholder="calisan@firma.com" value={emailInput} onChange={(event) => setEmailInput(event.target.value)} data-testid="input-user-email" />
                  <button className="pc-button primary" type="submit" disabled={lookup.isFetching} data-testid="button-lookup-user">
                    <Search size={13} />{lookup.isFetching ? 'Aranıyor…' : 'E-posta ile ara'}
                  </button>
                </div>
              </div>
            </form>
            {formError ? <div className="ua-callout critical" role="alert" style={{ marginTop: 12 }} data-testid="status-user-access-error"><AlertTriangle size={15} /><span>{formError}</span></div> : null}
            {lookup.isFetching ? <div style={{ marginTop: 14 }} data-testid="state-user-lookup-loading" aria-label="Hesap aranıyor"><div className="pc-skeleton" /><div className="pc-skeleton" /></div> : null}
            {lookup.isError ? <div className="ua-callout critical" role="alert" style={{ marginTop: 12 }} data-testid="state-user-lookup-error">
              <AlertTriangle size={15} /><span><strong>Hesap araması başarısız</strong>Sunucuya erişim veya kök yönetici yetkisini kontrol edin. Aynı tam e-posta ile yeniden deneyin.</span>
              <button className="pc-button" type="button" onClick={() => void lookup.refetch()} data-testid="button-retry-user-lookup">Yeniden dene</button>
            </div> : null}
            {submittedEmail && lookup.data && !lookup.isFetching ? (
              <div style={{ marginTop: 14 }} data-testid="panel-account-result">
                {account ? <>
                  <div className={`ua-callout ${verified ? 'positive' : 'critical'}`} role="status" data-testid="status-account-verification">
                    {verified ? <MailCheck size={16} /> : <AlertTriangle size={16} />}
                    <span><strong>{verified ? 'Clerk hesabı bulundu · e-posta doğrulandı' : 'E-posta doğrulaması gerekli'}</strong>
                      {verified ? 'Bu hesap için FVYS erişimi verilebilir.' : 'Hesap sahibi e-posta adresini Clerk içinde doğrulamalı. Erişim kaydı oluşturulamaz.'}</span>
                  </div>
                  <div className="ua-facts">
                    <div className="ua-fact"><span>Clerk hesabı</span><strong data-testid="text-account-name">{account.name || 'İsim belirtilmemiş'}</strong></div>
                    <div className="ua-fact"><span>E-posta</span><strong data-testid="text-account-email">{account.email}</strong></div>
                    <div className="ua-fact"><span>Clerk kullanıcı kimliği</span><strong data-testid="text-account-id">{account.userId}</strong></div>
                    <div className="ua-fact"><span>FVYS hedefi</span><strong data-testid="text-target-environment">{environmentLabel} veritabanı</strong></div>
                  </div>
                </> : <div className="ua-callout" role="status" data-testid="state-account-not-found">
                  <CircleHelp size={16} /><span><strong>Bu e-posta için Clerk hesabı bulunamadı</strong>Hesap ancak bu uygulamanın geçerli Clerk ortamında kayıtlıysa görünür. Geliştirme/üretim Clerk ortamı Test/Canlı FVYS veritabanından bağımsızdır.</span>
                </div>}
              </div>
            ) : null}
          </div>
          <div className="ua-footnote"><KeyRound size={12} style={{ verticalAlign: 'middle', marginRight: 5 }} />Parola Clerk’te kalır. Bu ekran parolayı istemez, göstermez veya saklamaz.</div>
        </div>

        <div className="ua-card">
          <div className="ua-card-head">
            <div><h2 className="ua-title">2. Çalışan erişimini tanımlayın</h2><p className="ua-sub">Atama, doğrulanmış hesaba seçili FVYS ortamında şirket kapsamlı çalışan erişimi yazar.</p></div>
            <span className="pc-env-logo prod"><UsersRound size={15} /></span>
          </div>
          {!submittedEmail || !lookup.data ? (
            <div className="ua-empty" data-testid="state-assignment-awaiting-lookup"><div><strong>Önce hesap araması gerekli</strong>E-posta ile Clerk hesabını bulduktan sonra çalışan kaydını oluşturabilir veya güncelleyebilirsiniz.</div></div>
          ) : !account ? (
            <div className="ua-empty" data-testid="state-assignment-no-account"><div><strong>Clerk hesabı bulunamadı</strong>FVYS çalışan erişimi verilemez.</div></div>
          ) : (
            <Form {...form}>
              <form onSubmit={submitAssignment} data-testid="form-user-access">
                <div className="ua-section">
                  <div className="ua-form-grid">
                    <FormField control={form.control} name="companyId" render={({ field }) => (
                      <FormItem className="ua-field ua-field-wide">
                        <FormLabel className="ua-label">Şirket <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><select className="ua-select" {...field} onChange={(event) => { field.onChange(event); form.setValue('branchId', ''); }} data-testid="select-access-company">
                          <option value="">Şirket seçin</option>
                          {lookup.data.companies.map((company) => <option value={company.id} key={company.id}>{company.name} · {company.code}</option>)}
                        </select></FormControl>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="branchId" render={({ field }) => (
                      <FormItem className="ua-field ua-field-wide">
                        <FormLabel className="ua-label">Şube kapsamı <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><select className="ua-select" {...field} disabled={!selectedCompany} data-testid="select-access-branch">
                          <option value="">Şirket genelinde (şube seçmeden)</option>
                          {(selectedCompany?.branches ?? []).map((branch) => <option value={branch.id} key={branch.id}>{branch.name} · {branch.code}</option>)}
                        </select></FormControl>
                        <FormDescription className="ua-sub">Şirket genelinde erişim için şube seçimini boş bırakın.</FormDescription>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="employeeCode" render={({ field }) => (
                      <FormItem className="ua-field">
                        <FormLabel className="ua-label">Çalışan kodu <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><input className="ua-input" maxLength={40} placeholder="Örn. CAL-014" {...field} data-testid="input-employee-code" /></FormControl>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="role" render={({ field }) => (
                      <FormItem className="ua-field">
                        <FormLabel className="ua-label">Çalışan rolü <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><select className="ua-select" value={field.value} onChange={(event) => changeRole(event.target.value as EmployeeRole)} data-testid="select-employee-role">
                          <option value="admin">Şirket yöneticisi</option>
                          <option value="planner">Planlama</option>
                          <option value="operator">Operasyon</option>
                          <option value="viewer">Görüntüleyici</option>
                        </select></FormControl>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="name" render={({ field }) => (
                      <FormItem className="ua-field">
                        <FormLabel className="ua-label">Ad <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><input className="ua-input" maxLength={100} {...field} data-testid="input-employee-name" /></FormControl>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="surname" render={({ field }) => (
                      <FormItem className="ua-field">
                        <FormLabel className="ua-label">Soyad <span aria-hidden="true">*</span></FormLabel>
                        <FormControl><input className="ua-input" maxLength={100} {...field} data-testid="input-employee-surname" /></FormControl>
                        <FormMessage className="ua-field-error" />
                      </FormItem>
                    )} />
                  </div>
                </div>

                <div className="ua-section">
                  <div className="ua-section-title">
                    <div><strong>Menü izinleri</strong><div className="ua-sub">Rol başlangıç izinleri; seçimleri gerektiğinde özelleştirin.</div></div>
                    <span className="ua-count" data-testid="text-permission-role">{selectedRole}</span>
                  </div>
                  <div className="ua-permission-head"><span>FVYS alanı</span><span style={{ textAlign: 'center' }}>Görüntüle</span><span style={{ textAlign: 'center' }}>Düzenle</span></div>
                  {menuGroups.map(({ group, items }) => <div key={group}>
                    <div className="ua-group-title">{group}</div>
                    {items.map(({ key, label }) => {
                      const entry = permissions?.[key] ?? { view: false, edit: false };
                      return <div className="ua-permission-row" key={key} data-testid={`permission-row-${key}`}>
                        <span>{label}</span>
                        <label aria-label={`${label} görüntüleme izni`}><input type="checkbox" checked={Boolean(entry.view)} onChange={(event) => {
                          const view = event.target.checked;
                          form.setValue(`menuPermissions.${key}.view`, view, { shouldDirty: true });
                          if (!view) form.setValue(`menuPermissions.${key}.edit`, false, { shouldDirty: true });
                        }} data-testid={`checkbox-view-${key}`} /><span className="sr-only">Görüntüle</span></label>
                        <label aria-label={`${label} düzenleme izni`}><input type="checkbox" checked={Boolean(entry.edit)} disabled={!entry.view} onChange={(event) => {
                          const edit = event.target.checked;
                          form.setValue(`menuPermissions.${key}.edit`, edit, { shouldDirty: true });
                          if (edit) form.setValue(`menuPermissions.${key}.view`, true, { shouldDirty: true });
                        }} data-testid={`checkbox-edit-${key}`} /><span className="sr-only">Düzenle</span></label>
                      </div>;
                    })}
                  </div>)}
                  <div className="ua-security">
                    <div className="ua-security-item"><CheckCircle2 size={13} />Düzenleme izni görüntüleme iznini de gerektirir.</div>
                    <div className="ua-security-item"><Shield size={13} />İzinler FVYS içindeki çalışan yetkileridir; proje yöneticisi erişimi değildir.</div>
                  </div>
                </div>
                {notice ? <div className="ua-result" role="status" data-testid="status-user-access-success"><Check size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />{notice}</div> : null}
                {formError ? <div className="ua-callout critical" role="alert" style={{ margin: '12px 18px 0' }} data-testid="status-user-access-error"><AlertTriangle size={14} /><span>{formError}</span></div> : null}
                <div className="ua-section" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="pc-button primary" type="submit" disabled={!canAssign || assignAccess.isPending} data-testid="button-save-user-access">
                    <Check size={13} />{assignAccess.isPending ? 'Kaydediliyor…' : editingEmployeeId ? 'Çalışan erişimini güncelle' : 'FVYS erişimi ver'}
                  </button>
                </div>
              </form>
            </Form>
          )}
          {!lookup.data?.companies.length && lookup.data ? <div className="ua-footnote" data-testid="state-no-companies">Seçili ortamda erişilebilir şirket kaydı yok. Atama yapılamaz.</div> : null}
        </div>

        <div className="ua-card" style={{ gridColumn: '1 / -1' }}>
          <div className="ua-card-head">
            <div><h2 className="ua-title">Mevcut çalışan erişimleri</h2><p className="ua-sub">Sadece aranan Clerk hesabının {environmentLabel} ortamındaki şirket ve şube kapsamları gösterilir.</p></div>
            <span className="pc-pill"><UsersRound size={13} />{shownMemberships.length} kayıt</span>
          </div>
          {!submittedEmail ? <div className="ua-empty" data-testid="state-memberships-awaiting-lookup"><div><strong>Hesap araması bekleniyor</strong>Mevcut FVYS çalışan erişimleri e-posta aramasından sonra görünür.</div></div> :
            lookup.isFetching ? <div style={{ padding: '10px 0' }} data-testid="state-memberships-loading"><div className="pc-skeleton" /><div className="pc-skeleton" /></div> :
              lookup.isError ? <div className="ua-empty" data-testid="state-memberships-error"><div><strong>Erişim kayıtları yüklenemedi</strong>Hesap araması başarıyla tamamlanınca kayıtlar burada gösterilir.</div></div> :
                !account ? <div className="ua-empty" data-testid="state-memberships-no-account"><div><strong>Clerk hesabı bulunamadı</strong>Önce geçerli Clerk ortamındaki hesabı bulun.</div></div> :
                  shownMemberships.length === 0 ? <div className="ua-empty" data-testid="state-memberships-empty"><div><strong>Bu ortamda çalışan erişimi yok</strong>Atama formunu kullanarak şirket kapsamında yeni erişim oluşturun.</div></div> :
                    <div style={{ padding: '0 18px' }} data-testid="list-user-memberships">
                      {shownMemberships.map((membership) => <div className="ua-membership" key={membership.employeeId} data-testid={`row-user-membership-${membership.employeeId}`}>
                        <div>
                          <div className="ua-member-name">{membership.name} {membership.surname} <span style={{ color: '#8a9b99', fontWeight: 500 }}>· {membership.employeeCode}</span></div>
                          <div className="ua-member-meta">{membershipScope(membership)} · {membership.role} · {membership.loginEmail || account.email}</div>
                          <span className={`ua-member-status ${membership.status === 'inactive' ? 'inactive' : ''}`} data-testid={`status-membership-${membership.employeeId}`}>
                            {membership.status === 'active' ? 'Etkin çalışan erişimi' : 'Etkin değil'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                          <button className="pc-button" type="button" onClick={() => chooseMembership(membership)} data-testid={`button-edit-membership-${membership.employeeId}`}>Formda düzenle</button>
                          {membership.status === 'active' ? (
                            <button
                              className="pc-button ua-revoke-button"
                              type="button"
                              onClick={() => {
                                setRevokeError('');
                                setRevokeTarget({ membership, environment });
                              }}
                              data-testid={`button-revoke-membership-${membership.employeeId}`}
                            >
                              <Trash2 size={12} /> Erişimi kaldır
                            </button>
                          ) : null}
                        </div>
                      </div>)}
                    </div>}
          <div className="ua-footnote">Erişimler yalnızca seçili FVYS veritabanından okunur. Canlı/Test seçimi Clerk kimliğini veya diğer ortamın kayıtlarını değiştirmez.</div>
        </div>
        </div>
       </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(revokeTarget)} onOpenChange={(open) => {
        if (!open && !revokeAccess.isPending) {
          setRevokeTarget(null);
          setRevokeError('');
        }
      }}>
        <AlertDialogContent className="ua-revoke-dialog" data-testid="dialog-revoke-user-access">
          <AlertDialogHeader>
            <AlertDialogTitle data-alert-dialog-title>FVYS erişimi kaldırılsın mı?</AlertDialogTitle>
            <AlertDialogDescription data-alert-dialog-description>
              {revokeTarget ? (
                <>
                  <strong>{revokeTarget.membership.name} {revokeTarget.membership.surname}</strong> kullanıcısının
                  {' '}{revokeTarget.membership.companyName}{revokeTarget.membership.branchName ? ` · ${revokeTarget.membership.branchName}` : ''} kapsamındaki
                  {' '}{revokeTarget.environment === 'live' ? 'Canlı' : 'Test'} FVYS erişimi kapatılacak.
                  Çalışan kaydı ve geçmiş işlem bağlantıları korunur; Clerk giriş hesabı silinmez.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revokeError ? (
            <div className="ua-callout critical" role="alert" data-testid="status-revoke-access-error">
              <AlertTriangle size={14} /><span>{revokeError}</span>
            </div>
          ) : null}
          <AlertDialogFooter className="ua-revoke-dialog-actions">
            <AlertDialogCancel disabled={revokeAccess.isPending} data-testid="button-cancel-revoke-access">Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              className="ua-revoke-button"
              disabled={revokeAccess.isPending}
              onClick={(event) => { event.preventDefault(); confirmRevokeAccess(); }}
              data-testid="button-confirm-revoke-access"
            >
              <Trash2 size={13} />{revokeAccess.isPending ? 'Kaldırılıyor…' : 'FVYS erişimini kaldır'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
