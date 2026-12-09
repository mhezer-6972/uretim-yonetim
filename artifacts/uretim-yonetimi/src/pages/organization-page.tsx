import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import { ArrowRight, Building2, CalendarDays, Check, Clock3, Copy, Factory, GitBranch, Layers3, Mail, Pencil, Plus, RefreshCw, Search, Trash2, UsersRound, X } from 'lucide-react';
import {
  useGetCompanies, useCreateCompany, useUpdateCompany, useDeleteCompany, getGetCompaniesQueryKey,
  useGetBranches, useCreateBranch, useUpdateBranch, useDeleteBranch, getGetBranchesQueryKey,
  useGetEmployees, useCreateEmployee, useUpdateEmployee, useDeleteEmployee, getGetEmployeesQueryKey,
  useGetWorkCalendars, useCreateWorkCalendar, useUpdateWorkCalendar, useDeleteWorkCalendar, getGetWorkCalendarsQueryKey,
  useGetShifts, useCreateShift, useUpdateShift, useDeleteShift, getGetShiftsQueryKey,
  useGetCalendarDays, useCreateCalendarDay, useUpdateCalendarDay, useDeleteCalendarDay, getGetCalendarDaysQueryKey,
  useGetWorkCenters, useCreateWorkCenter, useUpdateWorkCenter, useDeleteWorkCenter, getGetWorkCentersQueryKey,
  useGetOperationDefinitions, useCreateOperationDefinition, useUpdateOperationDefinition, useDeleteOperationDefinition, getGetOperationDefinitionsQueryKey,
  getGetOrganizationContextQueryKey, getGetDatabaseSettingsQueryKey, useInviteEmployee, useAcceptMembershipInvitation,
} from '@workspace/api-client-react';
import type { Branch, CalendarDay, Company, Employee, OperationDefinition, Shift, WorkCalendar, WorkCenter } from '@workspace/api-client-react';
import { ExcelImportPanel } from '@/components/excel-import';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { operationTemplate, parseOperationWorkbook } from './excel-import-policy';

type Section = 'companies' | 'branches' | 'employees' | 'calendars' | 'shifts' | 'days' | 'centers' | 'operations';
type RecordItem = Company | Branch | Employee | WorkCalendar | Shift | CalendarDay | WorkCenter | OperationDefinition;
type Field = { key: string; label: string; type?: 'text' | 'number' | 'date' | 'time' | 'email' | 'select'; options?: { value: string; label: string }[]; required?: boolean; hint?: string; multiline?: boolean };
const statusOptions = [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Pasif' }];
const roleOptions = [{ value: 'admin', label: 'Yönetici' }, { value: 'planner', label: 'Planlayıcı' }, { value: 'operator', label: 'Operatör' }, { value: 'viewer', label: 'Görüntüleyici' }];
const sections: { key: Section; title: string; subtitle: string; icon: typeof Building2; number: string }[] = [
  { key: 'companies', title: 'Firma', subtitle: 'Kurumsal kimlik', icon: Building2, number: '01' },
  { key: 'branches', title: 'Şubeler', subtitle: 'Üretim lokasyonları', icon: GitBranch, number: '02' },
  { key: 'employees', title: 'Ekip & yetkiler', subtitle: 'Çalışan erişimi', icon: UsersRound, number: '03' },
  { key: 'calendars', title: 'İş takvimleri', subtitle: 'Çalışma düzeni', icon: CalendarDays, number: '04' },
  { key: 'shifts', title: 'Vardiyalar', subtitle: 'Saat aralıkları', icon: Clock3, number: '05' },
  { key: 'days', title: 'Takvim günleri', subtitle: 'Günlük istisnalar', icon: CalendarDays, number: '06' },
  { key: 'centers', title: 'İş merkezleri', subtitle: 'Kapasite planı', icon: Factory, number: '07' },
  { key: 'operations', title: 'Operasyonlar', subtitle: 'İşlem tanımları', icon: Layers3, number: '08' },
];
const baseFields: Field[] = [{ key: 'code', label: 'Kod', required: true }, { key: 'name', label: 'Ad', required: true }];
const labels: Record<string, string> = { admin: 'Yönetici', planner: 'Planlayıcı', operator: 'Operatör', viewer: 'Görüntüleyici', active: 'Aktif', inactive: 'Pasif', working: 'Çalışma günü', non_working: 'Çalışılmayan gün' };
const titleOf = (item: RecordItem): string => 'name' in item ? item.name : 'day' in item ? new Date(`${item.day}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const codeOf = (item: RecordItem): string => 'code' in item ? item.code : 'employeeCode' in item ? item.employeeCode : 'day' in item ? item.day : '';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'İşlem tamamlanamadı. Bilgileri kontrol edip yeniden deneyin.';

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) { return <div className={`rounded-xl border border-[#d7e2e9] bg-[#fbfdfe] shadow-[0_2px_10px_rgba(19,46,71,.035)] ${className}`}>{children}</div>; }

export default function OrganizationPage() {
  const client = useQueryClient();
  const [section, setSection] = useState<Section>('companies');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<RecordItem | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<RecordItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [showAccept, setShowAccept] = useState(false);
  const [issuedInvitation, setIssuedInvitation] = useState<{ token: string; employeeName: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const companies = useGetCompanies(); const branches = useGetBranches(); const employees = useGetEmployees();
  const calendars = useGetWorkCalendars(); const shifts = useGetShifts(); const days = useGetCalendarDays();
  const centers = useGetWorkCenters(); const operations = useGetOperationDefinitions(); const context = useSignedInOrganizationContext();
  const createCompany = useCreateCompany(); const updateCompany = useUpdateCompany(); const deleteCompany = useDeleteCompany();
  const createBranch = useCreateBranch(); const updateBranch = useUpdateBranch(); const deleteBranch = useDeleteBranch();
  const createEmployee = useCreateEmployee(); const updateEmployee = useUpdateEmployee(); const deleteEmployee = useDeleteEmployee();
  const createCalendar = useCreateWorkCalendar(); const updateCalendar = useUpdateWorkCalendar(); const deleteCalendar = useDeleteWorkCalendar();
  const createShift = useCreateShift(); const updateShift = useUpdateShift(); const deleteShift = useDeleteShift();
  const createDay = useCreateCalendarDay(); const updateDay = useUpdateCalendarDay(); const deleteDay = useDeleteCalendarDay();
  const createCenter = useCreateWorkCenter(); const updateCenter = useUpdateWorkCenter(); const deleteCenter = useDeleteWorkCenter();
  const createOperation = useCreateOperationDefinition(); const updateOperation = useUpdateOperationDefinition(); const deleteOperation = useDeleteOperationDefinition();
  const invite = useInviteEmployee(); const accept = useAcceptMembershipInvitation();
  const queries = { companies, branches, employees, calendars, shifts, days, centers, operations };
  const activeQuery = queries[section];
  const records = (activeQuery.data ?? []) as RecordItem[];
  const filtered = records.filter(item => `${titleOf(item)} ${codeOf(item)}`.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr')));
  const selected = sections.find(s => s.key === section)!;
  const currentEmployee = context.data?.employee;
  const role = currentEmployee?.role;
  const isOwner = context.data?.isOwner === true;
  const organizationEdit = isOwner || Boolean(currentEmployee && canEmployeeAccessMenu(currentEmployee.role, currentEmployee.menuPermissions, 'organization', 'edit'));
  const branchAdmin = context.isSuccess && role === 'admin' && !!currentEmployee?.branchId;
  const canEdit = section === 'employees' ? isOwner || (branchAdmin && organizationEdit) : isOwner;
  const companyExists = !!companies.data?.length;
  const companyConflict = section === 'companies' && companyExists;
  const availableEmployeeBranches = (branches.data ?? []).filter(b => b.status === 'active' && (isOwner || b.id === currentEmployee?.branchId));
  const saving = [createCompany, updateCompany, createBranch, updateBranch, createEmployee, updateEmployee, createCalendar, updateCalendar, createShift, updateShift, createDay, updateDay, createCenter, updateCenter, createOperation, updateOperation].some(m => m.isPending);
  const deletingNow = [deleteCompany, deleteBranch, deleteEmployee, deleteCalendar, deleteShift, deleteDay, deleteCenter, deleteOperation].some(m => m.isPending);

  const invalidate = async () => {
    const refreshes = [
      getGetCompaniesQueryKey(), getGetBranchesQueryKey(), getGetEmployeesQueryKey(), getGetWorkCalendarsQueryKey(),
      getGetShiftsQueryKey(), getGetCalendarDaysQueryKey(), getGetWorkCentersQueryKey(), getGetOperationDefinitionsQueryKey(), getGetOrganizationContextQueryKey(),
    ].map(queryKey => client.invalidateQueries({ queryKey }));
    if (section === 'companies') refreshes.push(client.invalidateQueries({ queryKey: getGetDatabaseSettingsQueryKey() }));
    await Promise.all(refreshes);
  };
  const fields: Field[] = (() => {
    switch (section) {
      case 'companies': return [
        ...baseFields,
        { key: 'taxNumber', label: 'Vergi numarası', hint: 'Şirketin resmi vergi kimlik numarası.' },
        { key: 'taxOffice', label: 'Vergi dairesi' },
        { key: 'tradeRegistryNumber', label: 'Ticaret sicil numarası' },
        { key: 'address', label: 'Şirket adresi', multiline: true },
        { key: 'phone', label: 'Telefon', type: 'text' },
        { key: 'email', label: 'E-posta', type: 'email' },
      ];
      case 'branches': return [
        ...baseFields,
        { key: 'status', label: 'Durum', type: 'select', options: statusOptions },
        { key: 'contactName', label: 'Şube iletişim kişisi' },
        { key: 'address', label: 'Şube adresi', multiline: true },
        { key: 'phone', label: 'Telefon', type: 'text' },
        { key: 'email', label: 'E-posta', type: 'email' },
      ];
      case 'employees': return [
        { key: 'employeeCode', label: 'Çalışan kodu', required: true }, { key: 'name', label: 'Ad', required: true }, { key: 'surname', label: 'Soyad', required: true },
        { key: 'branchId', label: 'Aktif şube', type: 'select', required: true, hint: 'Çalışan erişimi için aktif şube ataması zorunludur.', options: [{ value: '', label: 'Şube seçin' }, ...availableEmployeeBranches.map(b => ({ value: b.id, label: b.name }))] },
        { key: 'role', label: 'Rol', type: 'select', options: roleOptions }, { key: 'status', label: 'Durum', type: 'select', options: statusOptions },
        { key: 'loginEmail', label: 'Giriş e-postası', type: 'email', hint: 'Davet kaydı için gerekli; davet anahtarını ayrıca güvenli yolla paylaşmalısınız.' },
      ];
      case 'calendars': return [...baseFields, { key: 'timeZone', label: 'Saat dilimi', hint: 'Örn. Europe/Istanbul' }];
      case 'shifts': return [...baseFields, { key: 'startTime', label: 'Başlangıç', type: 'time', required: true }, { key: 'endTime', label: 'Bitiş', type: 'time', required: true }];
      case 'days': return [
        { key: 'calendarId', label: 'İş takvimi', type: 'select', required: true, options: [{ value: '', label: 'Takvim seçin' }, ...(calendars.data ?? []).map(c => ({ value: c.id, label: c.name }))] },
        { key: 'day', label: 'Tarih', type: 'date', required: true },
        { key: 'working', label: 'Gün tipi', type: 'select', options: [{ value: 'working', label: 'Çalışma günü' }, { value: 'non_working', label: 'Çalışılmayan gün' }] },
        { key: 'shiftId', label: 'Vardiya', type: 'select', options: [{ value: '', label: 'Vardiya yok' }, ...(shifts.data ?? []).map(s => ({ value: s.id, label: s.name }))] },
      ];
      case 'centers': return [...baseFields, { key: 'calendarId', label: 'İş takvimi', type: 'select', options: [{ value: '', label: 'Takvim atanmamış' }, ...(calendars.data ?? []).map(c => ({ value: c.id, label: c.name }))] },
        { key: 'capacity', label: 'Kapasite', type: 'number', required: true, hint: 'Sıfırdan büyük olmalı.' }, { key: 'capacityUnit', label: 'Kapasite birimi', required: true, hint: 'Örn. adet/gün' }];
      case 'operations': return [...baseFields, { key: 'unit', label: 'Birim', required: true }, { key: 'fixedCost', label: 'Sabit maliyet', type: 'number', hint: 'Negatif olamaz.' }];
    }
  })();
  function openEditor(item: RecordItem | 'new') {
    setActionError(''); setNotice(''); setEditor(item);
    if (item === 'new') setForm({ status: 'active', role: 'operator', branchId: branchAdmin ? currentEmployee?.branchId ?? '' : '', working: 'working', capacity: '1', capacityUnit: 'adet/gün', fixedCost: '0', timeZone: 'Europe/Istanbul' });
    else setForm(Object.fromEntries(fields.map(field => [field.key, String((item as unknown as Record<string, unknown>)[field.key] ?? '')])));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setActionError('');
    if (!canEdit || (section !== 'companies' && !companyExists)) { setActionError('Bu kayıt için değiştirme yetkiniz yok.'); return; }
    const id = editor !== 'new' && editor ? editor.id : null;
    const code = form.code?.trim() ?? ''; const name = form.name?.trim() ?? '';
    try {
      switch (section) {
        case 'companies': {
          const data = {
            code,
            name,
            taxNumber: form.taxNumber?.trim() || null,
            taxOffice: form.taxOffice?.trim() || null,
            tradeRegistryNumber: form.tradeRegistryNumber?.trim() || null,
            address: form.address?.trim() || null,
            phone: form.phone?.trim() || null,
            email: form.email?.trim() || null,
          };
          if (id) await updateCompany.mutateAsync({ id, data }); else await createCompany.mutateAsync({ data });
          break;
        }
        case 'branches': {
          const data = {
            code,
            name,
            status: form.status as 'active' | 'inactive',
            contactName: form.contactName?.trim() || null,
            address: form.address?.trim() || null,
            phone: form.phone?.trim() || null,
            email: form.email?.trim() || null,
          };
          if (id) await updateBranch.mutateAsync({ id, data }); else await createBranch.mutateAsync({ data });
          break;
        }
        case 'employees': {
          if (!form.branchId || !availableEmployeeBranches.some(b => b.id === form.branchId)) throw new Error('Çalışan için yetkili olduğunuz aktif bir şube seçin.');
          const data = { employeeCode: form.employeeCode.trim(), name: name, surname: form.surname.trim(), branchId: form.branchId || null, role: form.role as 'admin' | 'planner' | 'operator' | 'viewer', status: form.status as 'active' | 'inactive', loginEmail: form.loginEmail?.trim() || null };
          if (id) await updateEmployee.mutateAsync({ id, data }); else await createEmployee.mutateAsync({ data }); break;
        }
        case 'calendars': { const data = { code, name, timeZone: form.timeZone.trim() }; if (id) await updateCalendar.mutateAsync({ id, data }); else await createCalendar.mutateAsync({ data }); break; }
        case 'shifts': { const data = { code, name, startTime: form.startTime, endTime: form.endTime }; if (id) await updateShift.mutateAsync({ id, data }); else await createShift.mutateAsync({ data }); break; }
        case 'days': {
          const data = { calendarId: form.calendarId, day: form.day, working: form.working as 'working' | 'non_working', shiftId: form.working === 'non_working' ? null : form.shiftId || null };
          if (id) await updateDay.mutateAsync({ id, data }); else await createDay.mutateAsync({ data }); break;
        }
        case 'centers': {
          const data = { code, name, calendarId: form.calendarId || null, capacity: Number(form.capacity), capacityUnit: form.capacityUnit.trim() };
          if (!Number.isFinite(data.capacity) || data.capacity <= 0) throw new Error('Kapasite sıfırdan büyük olmalı.');
          if (id) await updateCenter.mutateAsync({ id, data }); else await createCenter.mutateAsync({ data }); break;
        }
        case 'operations': {
          const data = { code, name, unit: form.unit.trim(), fixedCost: Number(form.fixedCost) };
          if (!Number.isFinite(data.fixedCost) || data.fixedCost < 0) throw new Error('Sabit maliyet negatif olamaz.');
          if (id) await updateOperation.mutateAsync({ id, data }); else await createOperation.mutateAsync({ data }); break;
        }
      }
      await invalidate(); setEditor(null); setNotice(id ? 'Kayıt güncellendi.' : 'Yeni kayıt oluşturuldu.');
    } catch (error) { setActionError(errorText(error)); }
  }
  async function remove() {
    if (!deleting) return;
    if (!canEdit) { setActionError('Bu kayıt için silme yetkiniz yok.'); return; }
    const id = deleting.id; setActionError('');
    const isEmployee = section === 'employees' && 'employeeCode' in deleting;
    const reason = deleteReason.trim();
    if (isEmployee && reason.length < 3) { setActionError('Silme nedeni zorunludur. En az 3 karakter girin.'); return; }
    try {
      switch (section) {
        case 'companies': await deleteCompany.mutateAsync({ id }); break;
        case 'branches': await deleteBranch.mutateAsync({ id }); break;
        case 'employees': await deleteEmployee.mutateAsync({ id, data: { reason } }); break;
        case 'calendars': await deleteCalendar.mutateAsync({ id }); break;
        case 'shifts': await deleteShift.mutateAsync({ id }); break;
        case 'days': await deleteDay.mutateAsync({ id }); break;
        case 'centers': await deleteCenter.mutateAsync({ id }); break;
        case 'operations': await deleteOperation.mutateAsync({ id }); break;
      }
      await invalidate(); setDeleting(null); setDeleteReason('');
      setNotice(isEmployee ? 'Kullanıcı pasifleştirildi; kayıt ve silme nedeni korundu.' : 'Kayıt silindi.');
    } catch (error) { setActionError(errorText(error)); }
  }
  async function issueInvitation(item: Employee) {
    if (!canEdit || section !== 'employees' || (branchAdmin && item.branchId !== currentEmployee?.branchId)) return;
    setActionError(''); setNotice('');
    try {
      const invitation = await invite.mutateAsync({ id: item.id });
      setCopied(false); setCopyError('');
      setIssuedInvitation({ token: invitation.oneTimeToken, employeeName: `${item.name} ${item.surname}`, expiresAt: invitation.expiresAt });
      invite.reset();
      await invalidate();
    } catch (error) { setActionError(errorText(error)); }
  }
  const meta = (item: RecordItem) => {
    if ('taxNumber' in item) return [item.taxNumber ? `Vergi no: ${item.taxNumber}` : '', item.taxOffice, item.email, item.phone].filter(Boolean).join(' · ') || 'Firma kimlik ve iletişim bilgileri';
    if ('contactName' in item) return [labels[item.status], item.contactName, item.email, item.phone, item.address].filter(Boolean).join(' · ');
    if ('employeeCode' in item) {
      const details = `${labels[item.role]} · ${branches.data?.find(b => b.id === item.branchId)?.name ?? 'Firma geneli'}${item.loginEmail ? ` · ${item.loginEmail}` : ''}`;
      return item.status === 'inactive' && item.lastDeletionReason ? `${details} · Son silme nedeni: ${item.lastDeletionReason}` : details;
    }
    if ('day' in item) return `${calendars.data?.find(c => c.id === item.calendarId)?.name ?? 'Takvim'} · ${labels[item.working]}${item.shiftId ? ` · ${shifts.data?.find(s => s.id === item.shiftId)?.name ?? 'Vardiya'}` : ''}`;
    if ('capacity' in item) return `${item.capacity.toLocaleString('tr-TR')} ${item.capacityUnit} · ${calendars.data?.find(c => c.id === item.calendarId)?.name ?? 'Takvim atanmamış'}`;
    if ('startTime' in item) return `${item.startTime.slice(0, 5)} — ${item.endTime.slice(0, 5)}`;
    if ('fixedCost' in item) return `${item.unit} · ${item.fixedCost.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ₺ sabit maliyet`;
    if ('timeZone' in item) return item.timeZone;
    return 'Ana firma kaydı';
  };
  return <div className="min-h-[calc(100dvh-100px)] text-[#19344a]">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[#1b4661] bg-[#193b53] px-6 py-6 text-[#e9f3f5] md:px-8 md:py-8">
      <div><p className="mb-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#7ed1c8]">SİSTEM / YAPILANDIRMA</p><h1 className="font-['Space_Grotesk'] text-2xl font-semibold tracking-[-.04em] md:text-4xl">Organizasyon yönetimi</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[#b5cbd5]">Firmanızın çalışma yapısını, ekibinizi ve üretim kapasitenizi tek yerden tanımlayın.</p></div>
      <div className="flex items-center gap-3 rounded-lg border border-white/15 bg-white/[.06] px-4 py-3"><div className="grid size-9 place-items-center rounded-md bg-[#60c9bc]/20 text-[#8adbd1]"><Building2 className="size-5" /></div><div><p className="text-[10px] uppercase tracking-wider text-[#a7beca]">Aktif çalışma alanı</p><p className="text-sm font-semibold" data-testid="text-organization-name">{context.data?.company?.name ?? companies.data?.[0]?.name ?? 'Firma kurulmadı'}</p></div></div>
    </div>
    <div className="grid gap-5 lg:grid-cols-[245px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Panel className="overflow-hidden p-2"><p className="px-3 pb-2 pt-3 text-[10px] font-bold uppercase tracking-[.17em] text-[#7993a2]">Yapılandırma</p>{sections.map(s => <button key={s.key} type="button" onClick={() => { setSection(s.key); setSearch(''); setNotice(''); setActionError(''); }} data-testid={`button-section-${s.key}`} className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${section === s.key ? 'bg-[#e5f3f2] text-[#126d71]' : 'text-[#536c7b] hover:bg-[#eef3f5] hover:text-[#193b53]'}`}><s.icon className="size-4 shrink-0" strokeWidth={1.8} /><span className="min-w-0 flex-1"><span className="block text-xs font-semibold">{s.title}</span><span className="block text-[10px] opacity-70">{s.subtitle}</span></span><span className="font-mono text-[10px] opacity-50">{s.number}</span></button>)}</Panel>
        <Panel className="p-4"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7b929e]">OTURUM KAPSAMI</p>{context.isLoading || companies.isLoading ? <div className="skeleton mt-3 h-12 rounded" /> : isOwner ? <div className="mt-3"><p className="text-xs font-semibold" data-testid="text-current-owner">Firma sahibi</p><p className="mt-1 text-[11px] text-[#738a96]">{companyExists ? 'Firma geneli · tüm tanımlar' : 'Firma kurulumuna hazır'}</p></div> : currentEmployee ? <div className="mt-3 flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-[#dceced] text-xs font-bold text-[#23777c]">{currentEmployee.name[0]}{currentEmployee.surname[0]}</span><div className="min-w-0"><p className="truncate text-xs font-semibold" data-testid="text-current-employee">{currentEmployee.name} {currentEmployee.surname}</p><p className="text-[11px] text-[#738a96]">{labels[currentEmployee.role]} · {branches.data?.find(b => b.id === currentEmployee.branchId)?.name ?? 'Şube belirlenemedi'}</p></div></div> : <p className="mt-3 text-xs leading-5 text-[#788e9a]">{context.isError ? 'Üyelik veya erişim durumu doğrulanamadı.' : 'Henüz bir firma üyeliği bulunamadı.'}</p>}</Panel>
      </div>
      <div className="min-w-0 space-y-4">
        {context.isError && !isOwner && <div role="alert" data-testid="status-organization-context-error" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7c9bd] bg-[#fff3ed] px-4 py-3 text-xs text-[#974733]"><span>Üyelik ve erişim doğrulanamadı. Çalışan hesabı kullanıyorsanız davet e-postasını doğru Clerk hesabıyla kabul edin; davet bağlantısı çalışmıyorsa firma sahibinden yeni davet isteyin.</span><button type="button" onClick={() => context.refetch()} data-testid="button-retry-organization-context" className="font-semibold underline">Yeniden dene</button></div>}
        {companies.isError && section !== 'companies' && <div role="alert" data-testid="status-organization-company-error" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7c9bd] bg-[#fff3ed] px-4 py-3 text-xs text-[#974733]"><span>Firma bilgileri yüklenemedi; yeni kayıt oluşturulamaz.</span><button type="button" onClick={() => companies.refetch()} data-testid="button-retry-organization-company" className="font-semibold underline">Yeniden dene</button></div>}
        {notice && <div role="status" data-testid="status-organization-notice" className="flex items-center gap-2 rounded-lg border border-[#badfd5] bg-[#eaf7f2] px-4 py-3 text-xs font-medium text-[#236657]"><Check className="size-4" />{notice}</div>}
        {actionError && !editor && <div role="alert" data-testid="status-organization-error" className="rounded-lg border border-[#e7c9bd] bg-[#fff3ed] px-4 py-3 text-xs text-[#974733]">{actionError}</div>}
        {isOwner && !companyExists && <Panel className="flex flex-wrap items-center justify-between gap-3 border-[#b6d8d5] bg-[#e9f5f3] p-4"><div><p className="text-sm font-semibold text-[#17565d]">Önce firmanızı tanımlayın</p><p className="mt-1 text-xs text-[#527d80]">Bu hesap için yalnızca bir firma oluşturulabilir. Şube ve üretim tanımları bu firmaya bağlanır.</p></div>{section !== 'companies' && <button type="button" onClick={() => setSection('companies')} data-testid="button-go-company" className="flex items-center gap-1 text-xs font-semibold text-[#176d73]">Firma kaydına git <ArrowRight className="size-3" /></button>}</Panel>}
        {section === 'operations' && canEdit && companyExists ? <ExcelImportPanel
          title="Operasyon tanımlarını Excel'den ekle"
          description="Operasyon kodu, adı, birimi ve sabit maliyeti toplu ekleyin; mevcut kodlar değişmeden korunur."
          fileName="operasyon-tanimlari-sablonu"
          testId="operation-definitions"
          sheets={operationTemplate}
          existingKeys={(operations.data ?? []).map((operation) => operation.code)}
          getKey={(operation) => operation.code}
          parseWorkbook={parseOperationWorkbook}
          importRecord={async (data) => { await createOperation.mutateAsync({ data }); }}
          onImported={async () => { await invalidate(); setNotice('Excel operasyon tanımları eklendi.'); }}
          disabled={operations.isLoading || operations.isError || !companyExists}
        /> : null}
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#dfe8ec] px-5 py-5 md:px-6">
            <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#26858a]">ORGANİZASYON / {selected.number}</p><h2 className="mt-1 font-['Space_Grotesk'] text-xl font-semibold tracking-tight md:text-2xl">{selected.title}</h2><p className="mt-1 text-xs text-[#738a96]">{selected.subtitle} · {records.length} kayıt</p></div>
            <button type="button" disabled={!canEdit || companyConflict || (!companyExists && section !== 'companies') || (section === 'employees' && !availableEmployeeBranches.length)} onClick={() => openEditor('new')} data-testid={`button-add-${section}`} className="inline-flex h-9 items-center gap-2 rounded-md bg-[#167980] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0f626a] disabled:cursor-not-allowed disabled:opacity-40"><Plus className="size-4" /> Yeni {section === 'companies' ? 'firma' : 'kayıt'}</button>
          </div>
          {!canEdit && companyExists && <div className="border-b border-[#e3e9e9] bg-[#f4f8f8] px-6 py-3 text-xs text-[#637e88]">Yalnızca firma sahibi {section === 'employees' ? 'tüm çalışanları yönetebilir; şube yöneticileri yalnızca kendi şubelerindeki çalışanları yönetebilir.' : 'bu tanımları değiştirebilir.'}</div>}
          {section === 'employees' && canEdit && !availableEmployeeBranches.length && <div className="border-b border-[#e3e9e9] bg-[#f4f8f8] px-6 py-3 text-xs text-[#637e88]">Çalışan eklemek için önce aktif bir şube oluşturun.</div>}
          <div className="flex flex-wrap items-center gap-3 border-b border-[#e5ebed] px-5 py-3 md:px-6">
            <div className="relative min-w-[190px] flex-1"><Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#93a4ac]" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={`${selected.title} içinde ara`} data-testid={`input-search-${section}`} className="h-9 w-full rounded-md border border-[#dce6e9] bg-[#f7fafb] pl-9 pr-3 text-xs outline-none focus:border-[#61b7b3] focus:ring-2 focus:ring-[#e0f3f0]" /></div>
            <span className="text-[11px] tabular-nums text-[#8295a0]">{filtered.length} gösteriliyor</span>
          </div>
          {activeQuery.isLoading ? <div className="space-y-3 p-5" data-testid="status-organization-loading">{[1, 2, 3, 4].map(n => <div key={n} className="skeleton h-15 rounded-lg" />)}</div> : activeQuery.isError ? <div className="flex flex-col items-center gap-3 px-6 py-14 text-center"><RefreshCw className="size-6 text-[#a67159]" /><p className="text-sm font-semibold">Kayıtlar yüklenemedi</p><p className="text-xs text-[#7d929c]">{errorText(activeQuery.error)}</p><button type="button" onClick={() => activeQuery.refetch()} data-testid="button-retry-organization" className="rounded-md border border-[#c9dce2] px-3 py-2 text-xs font-semibold">Yeniden dene</button></div> : filtered.length === 0 ? <div className="flex flex-col items-center px-6 py-16 text-center"><div className="grid size-12 place-items-center rounded-xl bg-[#e9f2f3] text-[#3a8790]"><selected.icon className="size-6" /></div><p className="mt-4 text-sm font-semibold">{search ? 'Eşleşen kayıt bulunamadı' : `Henüz ${selected.title.toLocaleLowerCase('tr')} kaydı yok`}</p><p className="mt-1 max-w-sm text-xs leading-5 text-[#8799a2]">{search ? 'Başka bir kod veya ad ile aramayı deneyin.' : 'İlk kaydı ekleyerek üretim yapılandırmanızı oluşturmaya başlayın.'}</p>{search && <button type="button" onClick={() => setSearch('')} data-testid="button-clear-search" className="mt-3 text-xs font-semibold text-[#167980]">Aramayı temizle</button>}</div> : <div className="divide-y divide-[#e9eef0]">{filtered.map(item => <div key={item.id} data-testid={`row-organization-${item.id}`} className="group flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#f3f8f8] md:px-6"><div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#e6f1f2] text-[#33828b]"><selected.icon className="size-4" strokeWidth={1.8} /></div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="truncate text-[13px] font-semibold" data-testid={`text-organization-name-${item.id}`}>{'employeeCode' in item ? `${item.name} ${item.surname}` : titleOf(item)}</p>{'status' in item && <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${item.status === 'active' ? 'bg-[#e4f5ed] text-[#32806a]' : 'bg-[#f1f0ed] text-[#849096]'}`}>{labels[item.status]}</span>}</div><p className="mt-0.5 truncate text-[11px] text-[#788d98]">{meta(item)}</p></div><span className="hidden shrink-0 rounded border border-[#dce7ea] bg-[#f6f9fa] px-2 py-1 font-mono text-[10px] text-[#64818c] sm:block">{codeOf(item)}</span>{canEdit && <div className="flex items-center gap-1"><button type="button" onClick={() => openEditor(item)} title="Düzenle" aria-label={`${titleOf(item)} düzenle`} data-testid={`button-edit-${item.id}`} className="grid size-8 place-items-center rounded-md text-[#66808b] hover:bg-[#e4eff0] hover:text-[#176d73]"><Pencil className="size-3.5" /></button>{section === 'employees' && 'employeeCode' in item && item.loginEmail && <button type="button" disabled={invite.isPending} onClick={() => issueInvitation(item)} title="Tek kullanımlık davet anahtarı oluştur" aria-label={`${item.name} için davet anahtarı oluştur`} data-testid={`button-invite-${item.id}`} className="grid size-8 place-items-center rounded-md text-[#66808b] hover:bg-[#e4eff0] hover:text-[#176d73]"><Mail className="size-3.5" /></button>}<button type="button" onClick={() => { setActionError(''); setDeleting(item); }} title="Sil" aria-label={`${titleOf(item)} sil`} data-testid={`button-delete-${item.id}`} className="grid size-8 place-items-center rounded-md text-[#a0807a] hover:bg-[#fff0eb] hover:text-[#bd5a43]"><Trash2 className="size-3.5" /></button></div>}</div>)}</div>}
        </Panel>
        <div className="grid gap-4 md:grid-cols-[1fr_auto]"><p className="text-[11px] leading-5 text-[#8398a2]">Firma kapsamı sunucu tarafından yönetilir. İş merkezleri firma genelindedir; şube ataması ve vardiya mola süresi mevcut API şemasında bulunmaz.</p><button type="button" onClick={() => { setShowAccept(true); setActionError(''); }} data-testid="button-accept-invitation" className="flex shrink-0 items-center gap-1.5 text-left text-[11px] font-semibold text-[#287a82] hover:underline"><Mail className="size-3.5" /> Davet kodum var</button></div>
      </div>
    </div>
    {issuedInvitation && <div className="fixed inset-0 z-50 grid place-items-center bg-[#102b3d]/65 p-4">
      <section role="dialog" aria-modal="true" aria-label="Tek kullanımlık davet anahtarı" className="w-full max-w-lg rounded-xl border border-[#b7d8d7] bg-[#fbfdfe] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div className="grid size-10 place-items-center rounded-lg bg-[#e0f2ef] text-[#167980]"><Mail className="size-5" /></div><button type="button" onClick={() => { setIssuedInvitation(null); setCopied(false); setCopyError(''); }} data-testid="button-close-issued-invitation" aria-label="Kapat" className="grid size-8 place-items-center rounded-md hover:bg-[#eaf1f2]"><X className="size-4" /></button></div>
        <h3 className="mt-4 font-['Space_Grotesk'] text-xl font-semibold">Davet anahtarınız hazır</h3>
        <p className="mt-2 text-sm leading-6 text-[#607d88]"><strong>{issuedInvitation.employeeName}</strong> için oluşturuldu. Sistem e-posta göndermez; bu anahtarı ilgili çalışanla güvenli bir kanaldan sizin paylaşmanız gerekir.</p>
        <div className="mt-5 rounded-lg border border-[#c9deda] bg-[#eff7f5] p-3"><p className="mb-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#407c7f]">TEK SEFER GÖSTERİLEN ANAHTAR</p><code data-testid="text-issued-invitation-token" className="block break-all select-all font-mono text-xs leading-6 text-[#193b53]">{issuedInvitation.token}</code></div>
        <p className="mt-3 text-xs leading-5 text-[#708a94]">Bu tek kullanımlık anahtar oluşturulduktan sonra 7 gün geçerlidir. Son kullanma: {new Date(issuedInvitation.expiresAt).toLocaleString('tr-TR')}.</p>
        {copyError && <p role="alert" className="mt-3 text-xs text-[#a04e3b]">{copyError}</p>}
        <div className="mt-6 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => { setIssuedInvitation(null); setCopied(false); setCopyError(''); }} data-testid="button-done-issued-invitation" className="h-9 rounded-md border border-[#d7e3e6] px-4 text-xs font-semibold">Kapat</button><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(issuedInvitation.token); setCopied(true); setCopyError(''); } catch { setCopyError('Panoya kopyalanamadı. Anahtarı seçip elle kopyalayın.'); } }} data-testid="button-copy-issued-invitation" className="inline-flex h-9 items-center gap-2 rounded-md bg-[#167980] px-4 text-xs font-semibold text-white hover:bg-[#0f626a]">{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? 'Kopyalandı' : 'Anahtarı kopyala'}</button></div>
      </section>
    </div>}
    {editor && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#102b3d]/55 p-3 backdrop-blur-[2px]" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setEditor(null); }}><section role="dialog" aria-modal="true" aria-label={`${selected.title} kaydı`} className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#d9e5e7] bg-[#fbfdfe] shadow-2xl"><div className="sticky top-0 z-10 flex items-start justify-between border-b border-[#e0e9ec] bg-[#fbfdfe] px-6 py-5"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#26858a]">{selected.title}</p><h3 className="mt-1 font-['Space_Grotesk'] text-xl font-semibold">{editor === 'new' ? 'Yeni kayıt oluştur' : 'Kaydı düzenle'}</h3></div><button type="button" onClick={() => setEditor(null)} data-testid="button-close-editor" aria-label="Kapat" className="grid size-8 place-items-center rounded-md hover:bg-[#eaf1f2]"><X className="size-4" /></button></div><form onSubmit={save} className="p-6"><div className="grid gap-4 sm:grid-cols-2">{fields.map(field => <label key={field.key} className={`block ${field.key === 'loginEmail' || field.multiline ? 'sm:col-span-2' : ''}`}><span className="mb-1.5 block text-[11px] font-semibold text-[#4b6674]">{field.label}{field.required && <span className="ml-1 text-[#b86752]">*</span>}</span>{field.type === 'select' ? <select value={form[field.key] ?? ''} onChange={e => setForm({ ...form, [field.key]: e.target.value })} required={field.required} data-testid={`select-${field.key}`} className="h-10 w-full rounded-md border border-[#cfdee3] bg-[#f7fafb] px-3 text-xs outline-none focus:border-[#53a8a7]">{field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : field.multiline ? <textarea value={form[field.key] ?? ''} onChange={e => setForm({ ...form, [field.key]: e.target.value })} required={field.required} rows={3} data-testid={`input-${field.key}`} className="w-full resize-y rounded-md border border-[#cfdee3] bg-[#f7fafb] px-3 py-2.5 text-xs outline-none focus:border-[#53a8a7] focus:ring-2 focus:ring-[#e0f3f0]" /> : <input type={field.type ?? 'text'} value={form[field.key] ?? ''} onChange={e => setForm({ ...form, [field.key]: e.target.value })} required={field.required} step={field.type === 'number' ? 'any' : undefined} min={field.key === 'capacity' ? '0.0001' : field.type === 'number' ? '0' : undefined} data-testid={`input-${field.key}`} className="h-10 w-full rounded-md border border-[#cfdee3] bg-[#f7fafb] px-3 text-xs outline-none focus:border-[#53a8a7] focus:ring-2 focus:ring-[#e0f3f0]" />}{field.hint && <span className="mt-1 block text-[10px] text-[#899ca5]">{field.hint}</span>}</label>)}</div>{actionError && <p role="alert" data-testid="status-editor-error" className="mt-4 rounded-md bg-[#fff0ea] px-3 py-2 text-xs text-[#a04e3b]">{actionError}</p>}<div className="mt-7 flex justify-end gap-2 border-t border-[#e3eaec] pt-5"><button type="button" onClick={() => setEditor(null)} data-testid="button-cancel-editor" className="h-9 rounded-md border border-[#d7e3e6] px-4 text-xs font-semibold">Vazgeç</button><button type="submit" disabled={saving} data-testid="button-save-organization" className="h-9 rounded-md bg-[#167980] px-5 text-xs font-semibold text-white hover:bg-[#0f626a] disabled:opacity-50">{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></div></form></section></div>}
    {deleting && <div className="fixed inset-0 z-50 grid place-items-center bg-[#102b3d]/55 p-4">
      <section role="alertdialog" aria-modal="true" aria-label={'employeeCode' in deleting ? 'Kullanıcıyı sil' : 'Kaydı sil'} className="w-full max-w-md rounded-xl bg-[#fbfdfe] p-6 shadow-2xl">
        <div className="grid size-10 place-items-center rounded-lg bg-[#fff0eb] text-[#b85f4a]"><Trash2 className="size-5" /></div>
        <h3 className="mt-4 text-lg font-semibold">{'employeeCode' in deleting ? 'Kullanıcıyı silmek istiyor musunuz?' : 'Kaydı silmek istiyor musunuz?'}</h3>
        <p className="mt-2 text-sm leading-6 text-[#758b96]">
          <strong className="text-[#193b53]">{'employeeCode' in deleting ? `${deleting.name} ${deleting.surname}` : titleOf(deleting)}</strong>
          {'employeeCode' in deleting
            ? ' pasif duruma alınacak. Hesabın erişimi ve bekleyen davetleri kapatılır; çalışan kaydı ve geçmişi veritabanında korunur.'
            : ' kalıcı olarak silinecek. Bağlı kayıtlar varsa sunucu silme işlemini reddedebilir.'}
        </p>
        {'employeeCode' in deleting && <label className="mt-4 block text-xs font-semibold text-[#4b6674]">
          Silme nedeni <span className="text-[#b86752]">*</span>
          <textarea
            required
            minLength={3}
            maxLength={500}
            rows={3}
            value={deleteReason}
            onChange={event => setDeleteReason(event.target.value)}
            placeholder="Örn. İşten ayrıldı, sözleşmesi sona erdi veya yanlışlıkla eklendi."
            data-testid="input-employee-deletion-reason"
            className="mt-1.5 w-full resize-y rounded-md border border-[#cfdee3] bg-[#f7fafb] px-3 py-2 text-xs leading-5 outline-none focus:border-[#53a8a7] focus:ring-2 focus:ring-[#e0f3f0]"
          />
          <span className="mt-1 block text-[10px] font-normal text-[#899ca5]">En az 3 karakter girin. Gerekçe kayıtla birlikte saklanır.</span>
        </label>}
        {actionError && <p role="alert" className="mt-3 text-xs text-[#a04e3b]">{actionError}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => { setDeleting(null); setDeleteReason(''); }} data-testid="button-cancel-delete" className="h-9 rounded-md border border-[#d7e3e6] px-4 text-xs font-semibold">Vazgeç</button>
          <button type="button" onClick={remove} disabled={deletingNow} data-testid="button-confirm-delete" className="h-9 rounded-md bg-[#b75b47] px-4 text-xs font-semibold text-white hover:bg-[#9f4735] disabled:opacity-50">
            {deletingNow ? 'Siliniyor…' : 'employeeCode' in deleting ? 'Kullanıcıyı sil' : 'Kaydı sil'}
          </button>
        </div>
      </section>
    </div>}
    {showAccept && <div className="fixed inset-0 z-50 grid place-items-center bg-[#102b3d]/55 p-4"><section role="dialog" aria-modal="true" aria-label="Daveti kabul et" className="w-full max-w-md rounded-xl bg-[#fbfdfe] p-6 shadow-2xl"><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-widest text-[#26858a]">EKİBE KATIL</p><h3 className="mt-1 text-lg font-semibold">Daveti kabul et</h3></div><button type="button" onClick={() => setShowAccept(false)} data-testid="button-close-invitation" aria-label="Kapat"><X className="size-4" /></button></div><p className="mt-3 text-xs leading-5 text-[#748c98]">Size iletilen davet anahtarını girin. Mevcut firma üyeliğiniz varsa işlem sunucu tarafından reddedilebilir.</p><form onSubmit={async e => { e.preventDefault(); setActionError(''); try { await accept.mutateAsync({ data: { invitationToken: inviteToken.trim() } }); await invalidate(); setShowAccept(false); setInviteToken(''); setNotice('Davet kabul edildi. Çalışma alanınıza hoş geldiniz.'); } catch (error) { setActionError(errorText(error)); } }}><label className="mt-5 block text-[11px] font-semibold text-[#4b6674]">Davet anahtarı<input required minLength={32} value={inviteToken} onChange={e => setInviteToken(e.target.value)} data-testid="input-invitation-token" className="mt-1.5 h-10 w-full rounded-md border border-[#cfdee3] bg-[#f7fafb] px-3 text-xs outline-none focus:border-[#53a8a7]" /></label>{actionError && <p role="alert" className="mt-3 text-xs text-[#a04e3b]">{actionError}</p>}<button type="submit" disabled={accept.isPending} data-testid="button-submit-invitation" className="mt-5 h-10 w-full rounded-md bg-[#167980] text-xs font-semibold text-white disabled:opacity-50">{accept.isPending ? 'İşleniyor…' : 'Daveti kabul et'}</button></form></section></div>}
  </div>;
}