import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpFromLine,
  BarChart3,
  CalendarDays,
  CircleAlert,
  FilePlus2,
  Hash,
  Landmark,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  WalletCards,
} from 'lucide-react';
import {
  getGetAccountMovementsQueryKey,
  getGetAccountCodeSuggestionQueryKey,
  getGetAccountsQueryKey,
  getGetInvoicesQueryKey,
  getGetOrdersQueryKey,
  getGetReportsQueryKey,
  getGetShipmentsQueryKey,
  getGetStockMovementsQueryKey,
  useCreateAccount,
  useCreateAccountMovement,
  useCreateInvoice,
  useCreateWholesaleInvoice,
  useDeleteAccount,
  useGetAccountMovements,
  useGetAccountCodeSuggestion,
  useGetAccounts,
  useGetExchangeRateSettings,
  useGetInvoices,
  useGetOrders,
  useGetShipments,
  useGetReports,
  useGetStockCards,
  useGetStockMovements,
  useGetWarehouses,
  useUpdateAccount,
  useUpdateInvoice,
  type Account,
  type AccountInput,
  type AccountMovementInput,
  type AccountMovementType,
  type AccountType,
  type ExchangeRateDirection,
  type Invoice,
  type InvoiceInput,
  type InvoiceStatus,
  type Order,
  type Shipment,
  type StockCard,
  type WholesaleInvoiceInput,
  type Reports,
} from '@workspace/api-client-react';
import { ExcelImportPanel } from '@/components/excel-import';
import { accountTemplate, parseAccountWorkbook } from './excel-import-policy';
import { Link, useLocation, useSearch } from 'wouter';
import { ShipmentBillingBadge, shipmentBillingLabels, shipmentHasBillableQuantity } from '@/components/shipment-billing';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type AccountFormValues = {
  type: AccountType;
  exchangeRateDirection: ExchangeRateDirection;
  code: string;
  accountingCode: string;
  warehouseCode: string;
  name: string;
  email: string;
  phone: string;
  taxNumber: string;
  taxOffice: string;
  address: string;
  notes: string;
  active: boolean;
};

type MovementFormValues = {
  transactionType: AccountMovementType;
  amount: string;
  description: string;
  invoiceId: string;
  movementDate: string;
};

type InvoiceFormValues = {
  orderId: string;
  invoiceDate: string;
  dueDate: string;
  unitPrice: string;
  taxRate: string;
  notes: string;
};

const today = () => new Date().toISOString().slice(0, 10);

function formatDate(value?: string | null, withTime = false) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', withTime ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(parsed);
}

function formatMoney(value: number | null | undefined) {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2 }).format(value ?? 0);
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'İşlem tamamlanamadı. Bilgileri kontrol edip tekrar deneyin.';
}

function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2.5" data-testid="loading-state">{Array.from({ length: rows }).map((_, index) => <Skeleton key={index} className="h-12 w-full rounded-md" />)}</div>;
}

function ErrorBlock({ onRetry, compact = false }: { onRetry: () => void; compact?: boolean }) {
  return <div className={cn('grid place-items-center rounded-md border border-red-200 bg-red-50/70 p-6 text-center', compact ? 'min-h-32' : 'min-h-44')} data-testid="error-state">
    <CircleAlert className="size-6 text-red-600" />
    <p className="mt-2 text-sm font-semibold text-red-900">Veriler alınamadı</p>
    <p className="mt-1 text-xs text-red-700">Sunucu bağlantısını kontrol edip tekrar deneyin.</p>
    <Button type="button" onClick={onRetry} variant="outline" className="mt-3 h-8 border-red-200 text-xs text-red-700" data-testid="button-retry">
      <RefreshCw className="size-3.5" /> Tekrar dene
    </Button>
  </div>;
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="grid min-h-40 place-items-center rounded-md border border-dashed border-border bg-card p-7 text-center" data-testid="empty-state">
    <Landmark className="size-7 text-slate-400" />
    <p className="mt-2 text-sm font-semibold text-[#18324c]">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{detail}</p>
    {action ? <div className="mt-3">{action}</div> : null}
  </div>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end" data-testid={`page-heading-${title.toLowerCase().replace(/\s+/g, '-')}`}>
    <div>
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">{title}</h1>
      <p className="mt-1 text-[11px] text-muted-foreground">{description}</p>
    </div>
    {action}
  </div>;
}

function Banner({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: ReactNode }) {
  return <div className="legacy-banner mb-3 flex min-h-[84px] items-center justify-between gap-4 overflow-hidden rounded-xl px-4 py-3 text-white shadow-sm md:px-5" data-testid="financial-page-banner">
    <div>
      <p className="text-[9px] font-bold uppercase tracking-[.18em] text-cyan-100">{kicker}</p>
      <h2 className="mt-1 text-xl font-bold tracking-tight">{title}</h2>
      <p className="mt-1 text-[11px] text-white/75">{description}</p>
    </div>
    {action}
  </div>;
}

function PrimaryButton({ children, ...props }: ComponentProps<typeof Button>) {
  return <Button {...props} className={cn('h-8 rounded-md bg-[#237ca8] px-3 text-xs shadow-sm hover:bg-[#1b678d]', props.className)}>{children}</Button>;
}

function Feedback({ message, tone = 'success' }: { message?: string; tone?: 'success' | 'error' }) {
  if (!message) return null;
  return <p className={cn('rounded-md border px-3 py-2 text-xs', tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')} role="status" data-testid={`feedback-${tone}`}>{message}</p>;
}

function StatusBadge({ value }: { value: string }) {
  const labels: Record<string, string> = { draft: 'Taslak', issued: 'Kesildi', paid: 'Ödendi', cancelled: 'İptal', customer: 'Müşteri', supplier: 'Tedarikçi', subcontractor: 'Taşeron', charge: 'Borç', payment: 'Tahsilat', adjustment: 'Düzeltme' };
  const styles: Record<string, string> = {
    draft: 'border-slate-200 bg-slate-50 text-slate-700',
    issued: 'border-sky-200 bg-sky-50 text-sky-700',
    paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    cancelled: 'border-red-200 bg-red-50 text-red-700',
    customer: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    supplier: 'border-amber-200 bg-amber-50 text-amber-800',
    subcontractor: 'border-violet-200 bg-violet-50 text-violet-700',
    charge: 'border-amber-200 bg-amber-50 text-amber-800',
    payment: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    adjustment: 'border-violet-200 bg-violet-50 text-violet-700',
  };
  return <Badge variant="outline" className={cn('text-[10px] font-semibold', styles[value] ?? 'border-border bg-muted text-muted-foreground')} data-testid={`status-${value}`}>{labels[value] ?? value}</Badge>;
}

function FieldError({ errors, name }: { errors: FieldErrors; name: string }) {
  const message = errors[name]?.message;
  return message ? <p className="text-[11px] text-red-600" data-testid={`error-${name}`}>{String(message)}</p> : null;
}

const accountDefaults: AccountFormValues = { type: 'customer', exchangeRateDirection: 'selling', code: '', accountingCode: '', warehouseCode: '', name: '', email: '', phone: '', taxNumber: '', taxOffice: '', address: '', notes: '', active: true };

function AccountForm({ initial, pending, serverError, onSubmit }: { initial?: Account; pending: boolean; serverError?: string; onSubmit: (body: AccountInput) => void }) {
  const rateSettings = useGetExchangeRateSettings();
  const form = useForm<AccountFormValues>({
    defaultValues: initial ? { type: initial.type, exchangeRateDirection: initial.exchangeRateDirection, code: initial.code ?? '', accountingCode: initial.accountingCode ?? '', warehouseCode: initial.warehouseCode ?? '', name: initial.name, email: initial.email ?? '', phone: initial.phone ?? '', taxNumber: initial.taxNumber ?? '', taxOffice: initial.taxOffice ?? '', address: initial.address ?? '', notes: initial.notes ?? '', active: initial.active } : accountDefaults,
  });
  const accountType = form.watch('type');
  const codeSuggestionParams = { type: accountType };
  const codeSuggestion = useGetAccountCodeSuggestion(codeSuggestionParams, {
    query: {
      enabled: !initial,
      queryKey: getGetAccountCodeSuggestionQueryKey(codeSuggestionParams),
    },
  });
  useEffect(() => {
    if (!initial && rateSettings.data && !form.getFieldState('exchangeRateDirection').isDirty) {
      form.setValue('exchangeRateDirection', rateSettings.data.defaultRateDirection);
    }
  }, [form, initial, rateSettings.data]);
  useEffect(() => {
    if (initial || !codeSuggestion.data) return;
    if (!form.getFieldState('accountingCode').isDirty) {
      form.setValue('accountingCode', codeSuggestion.data.accountingCode, { shouldDirty: false });
    }
    if (!form.getFieldState('warehouseCode').isDirty) {
      form.setValue('warehouseCode', codeSuggestion.data.warehouseCode, { shouldDirty: false });
    }
  }, [codeSuggestion.data, form, initial]);
  const submit = (values: AccountFormValues) => {
    const accountingCode = values.accountingCode.trim();
    const warehouseCode = values.warehouseCode.trim();
    onSubmit({
      type: values.type,
      exchangeRateDirection: values.exchangeRateDirection,
      code: values.code.trim() || null,
      accountingCode: !initial && (!accountingCode || accountingCode === codeSuggestion.data?.accountingCode) ? null : accountingCode || null,
      warehouseCode: !initial && (!warehouseCode || warehouseCode === codeSuggestion.data?.warehouseCode) ? null : warehouseCode || null,
      name: values.name.trim(),
      email: values.email.trim() || null,
      phone: values.phone.trim() || null,
      taxNumber: values.taxNumber.trim() || null,
      taxOffice: values.taxOffice.trim() || null,
      address: values.address.trim() || null,
      notes: values.notes.trim() || null,
      active: values.active,
    });
  };
  return <Form {...form}><form className="space-y-3" onSubmit={form.handleSubmit(submit)} data-testid="form-account">
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField control={form.control} name="type" rules={{ required: 'Hesap türü seçin.' }} render={({ field }) => <FormItem><FormLabel>Hesap türü</FormLabel><FormControl><select {...field} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-account-type"><option value="customer">Müşteri</option><option value="supplier">Tedarikçi</option><option value="subcontractor">Taşeron</option></select></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="code" render={({ field }) => <FormItem><FormLabel>Mevcut cari kodu <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></FormLabel><FormControl><Input {...field} maxLength={40} placeholder="Eski/harici kod" data-testid="input-account-code" /></FormControl><FormMessage /></FormItem>} />
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField control={form.control} name="accountingCode" render={({ field }) => <FormItem><FormLabel>THP cari kodu · Muhasebe</FormLabel><FormControl><Input {...field} maxLength={30} placeholder={accountType === 'customer' ? '120.01.001' : '320.01.001'} data-testid="input-accounting-code" /></FormControl><p className="text-[10px] text-muted-foreground">{codeSuggestion.isLoading && !initial ? 'Kod önerisi yükleniyor…' : 'Otomatik önerilir; düzenleyebilirsiniz. Grup varsayılanı 01.'}</p><FormMessage /></FormItem>} />
      <FormField control={form.control} name="warehouseCode" render={({ field }) => <FormItem><FormLabel>Alfanümerik cari kodu · Depo</FormLabel><FormControl><Input {...field} maxLength={30} placeholder={accountType === 'customer' ? 'MUS-1001' : accountType === 'supplier' ? 'TED-1001' : 'TAS-1001'} data-testid="input-warehouse-code" /></FormControl><p className="text-[10px] text-muted-foreground">Müşteri MUS, tedarikçi TED, taşeron TAS önekiyle otomatik önerilir.</p><FormMessage /></FormItem>} />
    </div>
    <FormField control={form.control} name="name" rules={{ required: 'Hesap adı zorunludur.' }} render={({ field }) => <FormItem><FormLabel>Hesap adı</FormLabel><FormControl><Input {...field} placeholder="Firma veya kişi adı" data-testid="input-account-name" /></FormControl><FormMessage /></FormItem>} />
    <FormField control={form.control} name="exchangeRateDirection" render={({ field }) => <FormItem><FormLabel>Kur yönü</FormLabel><FormControl><select {...field} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-account-rate-direction"><option value="buying">TCMB döviz alış kuru</option><option value="selling">TCMB döviz satış kuru</option></select></FormControl><p className="text-[10px] text-muted-foreground">{initial ? 'Bu cari kartının kur yönü.' : 'Ayarlar’daki varsayılan yeni cari kartı için ön seçili gelir.'}</p><FormMessage /></FormItem>} />
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField control={form.control} name="email" render={({ field }) => <FormItem><FormLabel>E-posta</FormLabel><FormControl><Input {...field} type="email" data-testid="input-account-email" /></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="phone" render={({ field }) => <FormItem><FormLabel>Telefon</FormLabel><FormControl><Input {...field} data-testid="input-account-phone" /></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="taxNumber" render={({ field }) => <FormItem><FormLabel>Vergi no</FormLabel><FormControl><Input {...field} data-testid="input-account-tax-number" /></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="taxOffice" render={({ field }) => <FormItem><FormLabel>Vergi dairesi</FormLabel><FormControl><Input {...field} data-testid="input-account-tax-office" /></FormControl><FormMessage /></FormItem>} />
    </div>
    <FormField control={form.control} name="address" render={({ field }) => <FormItem><FormLabel>Adres</FormLabel><FormControl><Textarea {...field} rows={2} data-testid="input-account-address" /></FormControl><FormMessage /></FormItem>} />
    <FormField control={form.control} name="notes" render={({ field }) => <FormItem><FormLabel>Notlar</FormLabel><FormControl><Textarea {...field} rows={2} data-testid="input-account-notes" /></FormControl><FormMessage /></FormItem>} />
    <FormField control={form.control} name="active" render={({ field }) => <FormItem className="flex items-center gap-2 space-y-0"><FormControl><input type="checkbox" checked={field.value} onChange={field.onChange} className="size-4 accent-[#237ca8]" data-testid="input-account-active" /></FormControl><FormLabel className="mb-0">Aktif hesap</FormLabel></FormItem>} />
    <FieldError errors={form.formState.errors} name="name" />
    {serverError ? <p className="text-xs text-red-600" role="alert" data-testid="text-account-form-error">{serverError}</p> : null}
    <DialogFooter><PrimaryButton type="submit" disabled={pending} data-testid="button-save-account">{pending ? 'Kaydediliyor...' : initial ? 'Hesabı güncelle' : 'Hesabı oluştur'}</PrimaryButton></DialogFooter>
  </form></Form>;
}

function MovementForm({ accountId, pending, serverError, onSubmit }: { accountId: string; pending: boolean; serverError?: string; onSubmit: (body: AccountMovementInput) => void }) {
  const form = useForm<MovementFormValues>({ defaultValues: { transactionType: 'payment', amount: '', description: '', invoiceId: '', movementDate: today() } });
  const transactionType = form.watch('transactionType');
  const invoiceParams = { accountId, status: 'issued' as const };
  const invoices = useGetInvoices(invoiceParams, { query: { queryKey: getGetInvoicesQueryKey(invoiceParams), enabled: transactionType === 'payment' } });
  useEffect(() => {
    if (transactionType !== 'payment') form.setValue('invoiceId', '');
  }, [transactionType, form]);
  return <Form {...form}><form className="space-y-3" onSubmit={form.handleSubmit((values) => onSubmit({ transactionType: values.transactionType, amount: Number(values.amount), description: values.description.trim(), invoiceId: values.invoiceId.trim() || null, movementDate: values.movementDate }))} data-testid={`form-movement-${accountId}`}>
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField control={form.control} name="transactionType" rules={{ required: 'Hareket türü seçin.' }} render={({ field }) => <FormItem><FormLabel>Hareket türü</FormLabel><FormControl><select {...field} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-movement-type"><option value="charge">Borç</option><option value="payment">Tahsilat / ödeme</option><option value="adjustment">Düzeltme</option></select></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="amount" rules={{ required: 'Tutar zorunludur.', validate: (value) => transactionType === 'adjustment' ? Number(value) !== 0 || 'Düzeltme sıfır olamaz.' : Number(value) > 0 || 'Tutar sıfırdan büyük olmalıdır.' }} render={({ field }) => <FormItem><FormLabel>{transactionType === 'adjustment' ? 'İmzalı düzeltme tutarı' : 'Tutar'}</FormLabel><FormControl><Input {...field} type="number" min={transactionType === 'adjustment' ? undefined : '0.0001'} step="0.0001" data-testid="input-movement-amount" /></FormControl><FormMessage /></FormItem>} />
    </div>
    {transactionType === 'adjustment' ? <p className="-mt-2 text-[10px] text-muted-foreground">Alacağı artırmak için artı, azaltmak için eksi tutar girin.</p> : null}
    <FormField control={form.control} name="movementDate" rules={{ required: 'Hareket tarihi zorunludur.' }} render={({ field }) => <FormItem><FormLabel>Hareket tarihi</FormLabel><FormControl><Input {...field} type="date" data-testid="input-movement-date" /></FormControl><FormMessage /></FormItem>} />
    <FormField control={form.control} name="description" rules={{ required: 'Açıklama zorunludur.' }} render={({ field }) => <FormItem><FormLabel>Açıklama</FormLabel><FormControl><Textarea {...field} rows={2} data-testid="input-movement-description" /></FormControl><FormMessage /></FormItem>} />
    <FormField control={form.control} name="invoiceId" rules={{ validate: (value) => !value || (invoices.data ?? []).some(invoice => invoice.id === value) || 'Bu cari hesaba ait bir fatura seçin.' }} render={({ field }) => <FormItem><FormLabel>Bağlantılı fatura <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></FormLabel><FormControl><select {...field} disabled={transactionType !== 'payment' || invoices.isLoading || invoices.isError || pending} className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-xs" data-testid="select-movement-invoice"><option value="">{transactionType !== 'payment' ? 'Fatura bağlantısı yalnızca tahsilatta kullanılır' : invoices.isLoading ? 'Faturalar yükleniyor…' : 'Faturasız / genel cari hareket'}</option>{(invoices.data ?? []).map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · Toplam {formatMoney(invoice.totalAmount)}</option>)}</select></FormControl><p className="text-[10px] text-muted-foreground">Fatura numarasından seçim yapın; teknik kimlik sistem tarafından gönderilir. Faturaya bağlı tahsilat için fatura önce “Kesildi” durumunda olmalıdır.</p><FormMessage /></FormItem>} />
    {transactionType === 'payment' && invoices.isError ? <p className="text-xs text-red-600" role="alert">Fatura listesi yüklenemedi. <button type="button" className="underline" onClick={() => void invoices.refetch()}>Yeniden dene</button></p> : null}
    {serverError ? <p className="text-xs text-red-600" role="alert" data-testid="text-movement-form-error">{serverError}</p> : null}
    <DialogFooter><PrimaryButton type="submit" disabled={pending} data-testid="button-save-movement">{pending ? 'Kaydediliyor...' : 'Hareketi kaydet'}</PrimaryButton></DialogFooter>
  </form></Form>;
}

export function AccountsPage() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [type, setType] = useState<'all' | AccountType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  const [editing, setEditing] = useState<Account | undefined>();
  const [movementDialog, setMovementDialog] = useState(false);
  const [feedback, setFeedback] = useState<string>();
  const [errorFeedback, setErrorFeedback] = useState<string>();
  const params = useMemo(() => ({ search: search.trim() || undefined, type: type === 'all' ? undefined : type }), [search, type]);
  const accounts = useGetAccounts(params);
  const allAccounts = useGetAccounts();
  const selected = accounts.data?.find((account) => account.id === selectedId) ?? null;
  const movements = useGetAccountMovements(selected?.id ?? '', { query: { enabled: Boolean(selected?.id), queryKey: getGetAccountMovementsQueryKey(selected?.id ?? '') } });
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const remove = useDeleteAccount();
  const createMovement = useCreateAccountMovement();

  const invalidateAccounts = () => {
    void client.invalidateQueries({ queryKey: getGetAccountsQueryKey(params) });
    void client.invalidateQueries({ queryKey: getGetAccountsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetReportsQueryKey() });
  };
  const saveAccount = (body: AccountInput) => {
    setFeedback(undefined); setErrorFeedback(undefined);
    const complete = () => { invalidateAccounts(); setAccountDialog(false); setEditing(undefined); setFeedback('Cari hesap kaydedildi.'); };
    if (editing) update.mutate({ id: editing.id, data: body }, { onSuccess: complete, onError: (error) => setErrorFeedback(errorText(error)) });
    else create.mutate({ data: body }, { onSuccess: (account) => { setSelectedId(account.id); complete(); }, onError: (error) => setErrorFeedback(errorText(error)) });
  };
  const deleteSelected = () => {
    if (!selected) return;
    if (!window.confirm(`${selected.name} cari kartını kalıcı olarak silmek istiyor musunuz?\n\nSilme işlemi geri alınamaz. Sipariş, sevkiyat, fatura, cari hareket veya satın alma siparişinde kullanılan kartlar silinemez.`)) return;
    remove.mutate({ id: selected.id }, { onSuccess: () => { invalidateAccounts(); void client.invalidateQueries({ queryKey: getGetAccountMovementsQueryKey(selected.id) }); setSelectedId(null); setFeedback('Cari hesap silindi.'); }, onError: (error) => setErrorFeedback(errorText(error)) });
  };
  const saveMovement = (body: AccountMovementInput) => {
    if (!selected) return;
    setFeedback(undefined); setErrorFeedback(undefined);
    createMovement.mutate({ id: selected.id, data: body }, { onSuccess: () => { void client.invalidateQueries({ queryKey: getGetAccountMovementsQueryKey(selected.id) }); invalidateAccounts(); void client.invalidateQueries({ queryKey: getGetInvoicesQueryKey() }); setMovementDialog(false); setFeedback('Cari hareket kaydedildi.'); }, onError: (error) => setErrorFeedback(errorText(error)) });
  };

  return <div className="animate-rise">
    <PageHeading eyebrow="Ticari görünürlük" title="Cari hesaplar" description="Müşteri, tedarikçi ve taşeron bakiyeleri ile hareketleri" action={<PrimaryButton onClick={() => { setEditing(undefined); setAccountDialog(true); }} data-testid="button-create-account"><Plus className="size-3.5" /> Yeni cari hesap</PrimaryButton>} />
    <ExcelImportPanel
      title="Cari hesapları Excel'den ekle"
      description="Müşteri, tedarikçi ve taşeron kartlarını toplu ekleyin. Mevcut kodlar değiştirilmeden atlanır."
      fileName="cari-hesaplar-sablonu"
      testId="accounts"
      sheets={accountTemplate}
      existingKeys={(allAccounts.data ?? []).map((account) => account.code || account.name)}
      getKey={(account) => account.code || account.name}
      parseWorkbook={parseAccountWorkbook}
      importRecord={async (data) => { await create.mutateAsync({ data }); }}
      onImported={invalidateAccounts}
      disabled={allAccounts.isLoading || allAccounts.isError}
    />
    <Banner kicker="Cari merkezi" title="Bakiyeyi hareketin kaynağıyla okuyun." description="Müşteri alacakları ve tedarikçi/taşeron borçları ayrı cari türleriyle izlenir." />
    <div className="mb-3 grid gap-2 sm:grid-cols-3">
      <Card className="border-border shadow-none"><CardContent className="p-3"><p className="control-label">Toplam cari</p><p className="text-2xl font-bold text-[#237ca8]" data-testid="text-account-count">{accounts.data?.length ?? 0}</p><p className="text-[10px] text-muted-foreground">Aktif filtre görünümü</p></CardContent></Card>
      <Card className="border-border shadow-none"><CardContent className="p-3"><p className="control-label">Alacak bakiyesi</p><p className="text-lg font-bold text-emerald-700" data-testid="text-receivable-balance">{formatMoney(accounts.data?.filter((account) => account.type === 'customer' && account.currentBalance > 0).reduce((sum, account) => sum + account.currentBalance, 0))}</p><p className="text-[10px] text-muted-foreground">Müşteri pozitif bakiyeleri</p></CardContent></Card>
      <Card className="border-border shadow-none"><CardContent className="p-3"><p className="control-label">Borç bakiyesi</p><p className="text-lg font-bold text-amber-700" data-testid="text-payable-balance">{formatMoney(Math.abs(accounts.data?.filter((account) => (account.type === 'supplier' || account.type === 'subcontractor') && account.currentBalance < 0).reduce((sum, account) => sum + account.currentBalance, 0) ?? 0))}</p><p className="text-[10px] text-muted-foreground">Tedarikçi ve taşeron negatif bakiyeleri</p></CardContent></Card>
    </div>
    <Feedback message={feedback} /><div className="mt-2"><Feedback message={errorFeedback} tone="error" /></div>
    <div className="grid gap-3 xl:grid-cols-[1.35fr_.9fr]">
      <Card className="border-border shadow-none">
        <CardHeader className="border-b border-border p-3"><div className="flex flex-wrap gap-2"><div className="relative min-w-[220px] flex-1"><Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><Input className="legacy-input pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari adı, kod veya iletişim ara" data-testid="input-search-accounts" /></div><select className="legacy-input min-w-36 px-3" value={type} onChange={(event) => setType(event.target.value as 'all' | AccountType)} data-testid="select-filter-account-type"><option value="all">Tüm hesaplar</option><option value="customer">Müşteriler</option><option value="supplier">Tedarikçiler</option><option value="subcontractor">Taşeronlar</option></select></div></CardHeader>
        <CardContent className="p-0">{accounts.isLoading ? <div className="p-3"><LoadingBlock /></div> : accounts.isError ? <div className="p-3"><ErrorBlock onRetry={() => void accounts.refetch()} /> </div> : !accounts.data?.length ? <div className="p-3"><EmptyState title="Cari hesap bulunamadı" detail={search ? 'Arama kriterinizi değiştirip tekrar deneyin.' : 'Müşteri, tedarikçi veya taşeron hesabı oluşturarak başlayın.'} action={!search ? <PrimaryButton onClick={() => setAccountDialog(true)} data-testid="button-empty-create-account"><Plus className="size-3.5" /> Hesap oluştur</PrimaryButton> : undefined} /></div> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="legacy-table-head"><tr><th className="px-3 py-2.5">Hesap / Cari kodları</th><th className="px-3 py-2.5">Tür</th><th className="px-3 py-2.5">İletişim</th><th className="px-3 py-2.5">Bakiye</th><th className="px-3 py-2.5">Durum</th><th /></tr></thead><tbody className="divide-y divide-border">{accounts.data.map((account) => <tr key={account.id} className={cn('group cursor-pointer hover:bg-sky-50/35', selectedId === account.id && 'bg-sky-50/60')} onClick={() => setSelectedId(account.id)} data-testid={`row-account-${account.id}`}><td className="px-3 py-3"><p className="font-bold text-[#18324e]" data-testid={`text-account-name-${account.id}`}>{account.name}</p><p className="mt-0.5 font-mono text-[10px] text-muted-foreground">THP: {account.accountingCode ?? '—'} · Depo: {account.warehouseCode ?? '—'}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{account.taxNumber ?? 'Vergi no girilmemiş'}</p></td><td className="px-3 py-3"><StatusBadge value={account.type} /></td><td className="px-3 py-3"><p>{account.email ?? '—'}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{account.phone ?? '—'}</p></td><td className={cn('whitespace-nowrap px-3 py-3 font-bold', account.currentBalance > 0 ? 'text-emerald-700' : account.currentBalance < 0 ? 'text-amber-700' : 'text-muted-foreground')} data-testid={`text-account-balance-${account.id}`}>{formatMoney(account.currentBalance)}</td><td className="px-3 py-3"><Badge variant="outline" className={cn('text-[10px]', account.active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-500')} data-testid={`status-account-active-${account.id}`}>{account.active ? 'Aktif' : 'Pasif'}</Badge></td><td className="px-3 py-3 text-right"><button type="button" className="inline-grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted" onClick={(event) => { event.stopPropagation(); setEditing(account); setAccountDialog(true); }} data-testid={`button-edit-account-${account.id}`}><Pencil className="size-3.5" /></button></td></tr>)}</tbody></table></div>}</CardContent>
      </Card>
      <Card className="border-border shadow-none">
        {!selected ? <CardContent className="p-3"><EmptyState title="Bir hesap seçin" detail="Bakiye ve cari hareketleri görmek için listeden bir hesap seçin." /></CardContent> : <><CardHeader className="border-b border-border p-3"><div className="flex items-start justify-between gap-3"><div><p className="eyebrow">{selected.type === 'customer' ? 'Müşteri hesabı' : selected.type === 'subcontractor' ? 'Taşeron hesabı' : 'Tedarikçi hesabı'}</p><CardTitle className="mt-1 text-base text-[#18324c]" data-testid={`text-selected-account-${selected.id}`}>{selected.name}</CardTitle><p className={cn('mt-1 text-lg font-bold', selected.currentBalance >= 0 ? 'text-emerald-700' : 'text-amber-700')} data-testid={`text-selected-balance-${selected.id}`}>{formatMoney(selected.currentBalance)}</p></div><div className="flex shrink-0 gap-1"><Button type="button" variant="outline" className="h-8 text-xs" onClick={() => { setEditing(selected); setAccountDialog(true); }} data-testid="button-edit-selected-account"><Pencil className="size-3.5" /> Düzenle</Button><Button type="button" variant="outline" className="h-8 border-red-200 bg-white text-xs text-red-700 hover:bg-red-50" onClick={deleteSelected} disabled={remove.isPending} aria-label="Seçili cari hesabı sil" title="Cari hesabı sil" data-testid="button-delete-selected-account"><Trash2 className="size-3.5" /><span>Sil</span></Button></div></div></CardHeader><CardContent className="p-3"><div className="mb-3 grid grid-cols-2 gap-2 text-xs"><div><p className="control-label">E-posta</p><p data-testid={`text-selected-email-${selected.id}`}>{selected.email ?? '—'}</p></div><div><p className="control-label">Telefon</p><p data-testid={`text-selected-phone-${selected.id}`}>{selected.phone ?? '—'}</p></div></div><div className="mb-3 flex items-center justify-between border-b border-border pb-2"><div><p className="text-xs font-semibold text-[#18324c]">Cari hareketler</p><p className="text-[10px] text-muted-foreground">API bakiyesi hareket delta'larıyla izlenir.</p></div><PrimaryButton onClick={() => setMovementDialog(true)} data-testid="button-create-movement"><Plus className="size-3.5" /> Hareket ekle</PrimaryButton></div>{movements.isLoading ? <LoadingBlock rows={3} /> : movements.isError ? <ErrorBlock compact onRetry={() => void movements.refetch()} /> : !movements.data?.length ? <EmptyState title="Hareket yok" detail="Bu hesap için henüz cari hareket kaydı bulunmuyor." /> : <div className="divide-y divide-border">{movements.data.map((movement) => <div key={movement.id} className="flex items-start gap-2 py-2.5" data-testid={`row-movement-${movement.id}`}><span className={cn('mt-1 grid size-6 shrink-0 place-items-center rounded-full', movement.balanceDelta >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}><Activity className="size-3.5" /></span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{movement.description}</p><p className={cn('whitespace-nowrap text-xs font-bold', movement.balanceDelta >= 0 ? 'text-emerald-700' : 'text-amber-700')} data-testid={`text-movement-delta-${movement.id}`}>{movement.balanceDelta >= 0 ? '+' : ''}{formatMoney(movement.balanceDelta)}</p></div><div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground"><StatusBadge value={movement.transactionType} /><span>{formatDate(movement.movementDate)}</span>{movement.invoiceId ? <span>Fatura: {movement.invoiceId}</span> : null}</div></div></div>)}</div>}</CardContent></>}
      </Card>
    </div>
    <Dialog open={accountDialog} onOpenChange={(open) => { setAccountDialog(open); if (!open) setEditing(undefined); }}><DialogContent><DialogHeader><DialogTitle>{editing ? 'Cari hesabı düzenle' : 'Yeni cari hesap'}</DialogTitle><DialogDescription>Müşteri, tedarikçi veya taşeron kartını güncel bilgilerle kaydedin.</DialogDescription></DialogHeader><AccountForm initial={editing} pending={create.isPending || update.isPending} serverError={errorFeedback} onSubmit={saveAccount} /></DialogContent></Dialog>
    <Dialog open={movementDialog} onOpenChange={setMovementDialog}><DialogContent><DialogHeader><DialogTitle>Cari hareket ekle</DialogTitle><DialogDescription>{selected?.name} hesabına borç, tahsilat veya düzeltme kaydı ekleyin.</DialogDescription></DialogHeader>{selected ? <MovementForm accountId={selected.id} pending={createMovement.isPending} serverError={errorFeedback} onSubmit={saveMovement} /> : null}</DialogContent></Dialog>
  </div>;
}

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;
function validDateInput(value: string) {
  if (!isoDatePattern.test(value)) return false;
  return !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());
}
const dateRule = (label: string) => ({
  required: `${label} zorunludur.`,
  validate: (value: string) => validDateInput(value) || `${label} geçerli bir tarih olmalıdır.`,
});
function dueDateRule(getInvoiceDate: () => string) {
  return {
    required: 'Vade tarihi zorunludur.',
    validate: (value: string) => {
      if (!validDateInput(value)) return 'Vade tarihi geçerli bir tarih olmalıdır.';
      const start = getInvoiceDate();
      return !validDateInput(start) || value >= start || 'Vade tarihi fatura tarihinden önce olamaz.';
    },
  };
}

function AutoNumberNote() {
  return <div className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50/70 p-2.5 text-[11px] leading-5 text-[#18324c]" data-testid="text-invoice-auto-number">
    <Hash className="mt-0.5 size-3.5 shrink-0 text-primary" />
    <p>Belge numarası otomatik verilir. Taslak <b className="font-mono">TASLAK-…</b> geçici kimliğiyle kaydedilir ve mali numara tüketmez; fatura <b>Kesildi</b> durumuna alındığında yıllık sıradaki <b className="font-mono">FVS{new Date().getFullYear()}#########</b> numarası atanır.</p>
  </div>;
}

function InvoiceForm({ accounts, orders, pending, serverError, onSubmit }: { accounts: Account[]; orders: Order[]; pending: boolean; serverError?: string; onSubmit: (body: InvoiceInput) => void }) {
  const form = useForm<InvoiceFormValues>({ defaultValues: { orderId: '', invoiceDate: today(), dueDate: today(), unitPrice: '', taxRate: '20', notes: '' } });
  const selectedOrder = orders.find((order) => order.id === form.watch('orderId'));
  const selectedAccount = selectedOrder
    ? selectedOrder.customerAccountId
      ? accounts.find((account) => account.id === selectedOrder.customerAccountId)
      : accounts.find((account) => account.name.trim().toLocaleLowerCase('tr-TR') === selectedOrder.customerName.trim().toLocaleLowerCase('tr-TR'))
    : undefined;
  const submit = (values: InvoiceFormValues) => {
    if (!selectedOrder || !selectedAccount?.active) return;
    onSubmit({ accountId: selectedAccount.id, orderId: selectedOrder.id, invoiceDate: values.invoiceDate, dueDate: values.dueDate, unitPrice: Number(values.unitPrice), taxRate: Number(values.taxRate), notes: values.notes.trim() || null });
  };
  return <Form {...form}><form className="space-y-3" onSubmit={form.handleSubmit(submit)} data-testid="form-invoice">
    <AutoNumberNote />
    <FormField control={form.control} name="orderId" rules={{ required: 'Sipariş seçin.' }} render={({ field }) => <FormItem><FormLabel>Sipariş bağlantısı</FormLabel><FormControl><select {...field} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-invoice-order"><option value="">{orders.length ? 'Sipariş seçin' : 'Faturalanabilir sipariş yok'}</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} · {order.customerName} · {order.productName}</option>)}</select></FormControl><FormMessage /></FormItem>} />
    {selectedOrder ? <div className="rounded-md border border-sky-200 bg-sky-50/60 p-3 text-xs" data-testid={`invoice-order-snapshot-${selectedOrder.id}`}><p className="font-semibold text-[#18324c]">Siparişten alınan kalem</p><div className="mt-2 grid gap-2 sm:grid-cols-2"><span>Ürün: <b>{selectedOrder.productName}</b></span><span>Miktar: <b>{selectedOrder.quantity.toLocaleString('tr-TR')}</b></span><span>Cari: <b>{selectedAccount?.name ?? 'Aktif cari bulunamadı'}</b></span><span>Termin: <b>{formatDate(selectedOrder.dueDate)}</b></span></div></div> : null}
    <div className="grid gap-3 sm:grid-cols-2"><FormField control={form.control} name="invoiceDate" rules={dateRule('Fatura tarihi')} render={({ field }) => <FormItem><FormLabel>Fatura tarihi</FormLabel><FormControl><Input {...field} type="date" data-testid="input-invoice-date" /></FormControl><FormMessage /></FormItem>} /><FormField control={form.control} name="dueDate" rules={dueDateRule(() => form.getValues('invoiceDate'))} render={({ field }) => <FormItem><FormLabel>Vade tarihi</FormLabel><FormControl><Input {...field} type="date" data-testid="input-invoice-due-date" /></FormControl><FormMessage /></FormItem>} /></div>
    <div className="grid gap-3 sm:grid-cols-2"><FormField control={form.control} name="unitPrice" rules={{ required: 'Birim fiyat zorunludur.', validate: (value) => (Number.isFinite(Number(value)) && Number(value) >= 0) || 'Birim fiyat negatif olamaz.' }} render={({ field }) => <FormItem><FormLabel>Birim fiyat</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-invoice-unit-price" /></FormControl><FormMessage /></FormItem>} /><FormField control={form.control} name="taxRate" rules={{ required: 'Vergi oranı zorunludur.', validate: (value) => Number(value) >= 0 && Number(value) <= 100 || 'Vergi oranı 0 ile 100 arasında olmalıdır.' }} render={({ field }) => <FormItem><FormLabel>Vergi oranı (%)</FormLabel><FormControl><Input {...field} type="number" min="0" max="100" step="0.01" data-testid="input-invoice-tax-rate" /></FormControl><FormMessage /></FormItem>} /></div>
    <FormField control={form.control} name="notes" render={({ field }) => <FormItem><FormLabel>Notlar <span className="font-normal text-muted-foreground">(opsiyonel)</span></FormLabel><FormControl><Textarea {...field} rows={2} data-testid="input-invoice-notes" /></FormControl><FormMessage /></FormItem>} />
    {selectedOrder && !selectedAccount ? <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="alert" data-testid="text-invoice-order-warning">Bu sipariş aktif bir müşteri hesabına bağlı değil. Fatura oluşturulamaz.</p> : null}
    {serverError ? <p className="text-xs text-red-600" role="alert" data-testid="text-invoice-form-error">{serverError}</p> : null}
    <DialogFooter><PrimaryButton type="submit" disabled={pending || !selectedAccount} data-testid="button-save-invoice">{pending ? 'Oluşturuluyor...' : 'Taslak fatura oluştur'}</PrimaryButton></DialogFooter>
  </form></Form>;
}

type WholesaleDraftLine = { key: string; stockCardId: string; quantity: string; unitPrice: string; taxRate: string; origin: 'shipment' | 'manual' };
type WholesaleFormValues = { accountId: string; invoiceDate: string; dueDate: string; notes: string };
type BillableAggregate = { stockCardId: string; stockCode: string; stockName: string; unit: string; remainingQuantity: number };

const MAX_LINKED_SHIPMENTS = 50;
const lineKey = (seed: string) => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${seed}-${Math.random().toString(36).slice(2)}`;
const roundQty = (value: number) => Math.round(value * 10000) / 10000;

function sameCustomer(shipment: Shipment, account: Account | undefined) {
  if (!account) return false;
  if (shipment.customerAccountId) return shipment.customerAccountId === account.id;
  return shipment.customerName.trim().toLocaleLowerCase('tr-TR') === account.name.trim().toLocaleLowerCase('tr-TR');
}

function aggregateBillable(selected: Shipment[]) {
  const map = new Map<string, BillableAggregate>();
  selected.forEach((shipment) => (shipment.billableItems ?? []).forEach((item) => {
    if (item.remainingQuantity <= 0) return;
    const current = map.get(item.stockCardId);
    if (current) current.remainingQuantity = roundQty(current.remainingQuantity + item.remainingQuantity);
    else map.set(item.stockCardId, { ...item, remainingQuantity: roundQty(item.remainingQuantity) });
  }));
  return map;
}

function WholesaleInvoiceForm({ accounts, cards, shipments, initialShipmentId, pending, serverError, onSubmit }: {
  accounts: Account[];
  cards: StockCard[];
  shipments: Shipment[];
  initialShipmentId?: string;
  pending: boolean;
  serverError?: string;
  onSubmit: (body: WholesaleInvoiceInput) => void;
}) {
  const form = useForm<WholesaleFormValues>({ defaultValues: { accountId: '', invoiceDate: today(), dueDate: today(), notes: '' } });
  const accountId = form.watch('accountId');
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const [selectedShipmentIds, setSelectedShipmentIds] = useState<string[]>([]);
  const [lines, setLines] = useState<WholesaleDraftLine[]>([]);
  const [lineNotice, setLineNotice] = useState('');
  const [preselectNotice, setPreselectNotice] = useState<{ tone: 'info' | 'warn'; text: string }>();
  const preselectDone = useRef(false);
  const cardById = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const customerShipments = useMemo(() => shipments.filter((shipment) => sameCustomer(shipment, selectedAccount)), [shipments, selectedAccount]);
  const availableShipments = useMemo(() => customerShipments.filter(shipmentHasBillableQuantity), [customerShipments]);
  const selectedShipments = useMemo(() => availableShipments.filter((shipment) => selectedShipmentIds.includes(shipment.id)), [availableShipments, selectedShipmentIds]);
  const billable = useMemo(() => aggregateBillable(selectedShipments), [selectedShipments]);
  const linked = selectedShipments.length > 0;

  const rebuildFromShipments = (nextIds: string[], source: Shipment[]) => {
    const nextSelected = source.filter((shipment) => nextIds.includes(shipment.id));
    const aggregate = aggregateBillable(nextSelected);
    setLines((current) => {
      const previous = new Map(current.map((line) => [line.stockCardId, line]));
      const imported: WholesaleDraftLine[] = [...aggregate.values()].map((item) => {
        const card = cardById.get(item.stockCardId);
        const prior = previous.get(item.stockCardId);
        return {
          key: prior?.key ?? lineKey(item.stockCardId),
          stockCardId: item.stockCardId,
          quantity: String(item.remainingQuantity),
          unitPrice: prior?.unitPrice ?? String(card?.salesPrice ?? 0),
          taxRate: prior?.taxRate ?? String(card?.vatRate ?? 20),
          origin: 'shipment',
        };
      });
      return nextIds.length ? imported : current.filter((line) => line.origin === 'manual');
    });
    setLineNotice(nextIds.length ? `${nextIds.length} irsaliyeden ${aggregate.size} ürünün kalan faturalanabilir miktarı aktarıldı.` : '');
  };

  useEffect(() => {
    if (preselectDone.current || !initialShipmentId) return;
    preselectDone.current = true;
    const target = shipments.find((shipment) => shipment.id === initialShipmentId);
    if (!target) { setPreselectNotice({ tone: 'warn', text: 'Seçilen sevkiyat bulunamadı. Müşteriyi ve irsaliyeleri elle seçin.' }); return; }
    const account = accounts.find((item) => sameCustomer(target, item));
    if (!account) { setPreselectNotice({ tone: 'warn', text: `${target.shipmentNumber} aktif bir müşteri carisine bağlı değil. Önce cari kartını eşleştirin.` }); return; }
    form.setValue('accountId', account.id);
    if (!shipmentHasBillableQuantity(target)) {
      setPreselectNotice({ tone: 'warn', text: `${target.shipmentNumber} için faturalanabilir kalan miktar yok (${shipmentBillingLabels[target.billingStatus ?? 'unbilled']}).` });
      return;
    }
    setSelectedShipmentIds([target.id]);
    rebuildFromShipments([target.id], [target]);
    setPreselectNotice({ tone: 'info', text: `${target.shipmentNumber} irsaliyesi ve ${account.name} carisi seçildi. Aynı müşterinin diğer irsaliyelerini de ekleyebilirsiniz.` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShipmentId, shipments, accounts]);

  const toggleShipment = (id: string) => {
    const next = selectedShipmentIds.includes(id) ? selectedShipmentIds.filter((item) => item !== id) : [...selectedShipmentIds, id];
    if (next.length > MAX_LINKED_SHIPMENTS) { setLineNotice(`Bir faturaya en fazla ${MAX_LINKED_SHIPMENTS} irsaliye bağlanabilir.`); return; }
    if (!selectedShipmentIds.length && lines.some((line) => line.origin === 'manual') && !window.confirm('İrsaliye bağlandığında elle eklenen kalemler, irsaliyelerin kalan miktarlarıyla değiştirilecek. Devam edilsin mi?')) return;
    setSelectedShipmentIds(next);
    rebuildFromShipments(next, availableShipments);
  };
  const selectAllShipments = () => {
    const next = availableShipments.slice(0, MAX_LINKED_SHIPMENTS).map((shipment) => shipment.id);
    setSelectedShipmentIds(next);
    rebuildFromShipments(next, availableShipments);
  };
  const clearShipments = () => { setSelectedShipmentIds([]); rebuildFromShipments([], availableShipments); };

  const changeAccount = (next: string) => {
    if (next === accountId) return;
    if ((selectedShipmentIds.length || lines.some((line) => line.origin === 'shipment')) && !window.confirm('Müşteri değişirse seçili irsaliyeler ve aktarılan kalemler temizlenecek. Devam edilsin mi?')) return;
    form.setValue('accountId', next, { shouldValidate: true });
    setSelectedShipmentIds([]);
    setLines((current) => current.filter((line) => line.origin === 'manual'));
    setLineNotice('');
    setPreselectNotice(undefined);
  };

  const computedLines = lines.map((line) => {
    const quantity = Number(line.quantity);
    const unitPrice = Number(line.unitPrice);
    const taxRate = Number(line.taxRate);
    const q = Number.isFinite(quantity) ? quantity : 0;
    const p = Number.isFinite(unitPrice) ? unitPrice : 0;
    const t = Number.isFinite(taxRate) ? taxRate : 0;
    const subtotal = Math.round((q * p + Number.EPSILON) * 100) / 100;
    const taxAmount = Math.round((subtotal * t / 100 + Number.EPSILON) * 100) / 100;
    const cap = line.origin === 'shipment' ? billable.get(line.stockCardId)?.remainingQuantity : undefined;
    const issues: string[] = [];
    if (line.quantity.trim() === '' || !Number.isFinite(quantity) || quantity <= 0) issues.push('Miktar sıfırdan büyük olmalı.');
    else if (cap !== undefined && quantity > cap + 1e-9) issues.push(`İrsaliyelerde kalan miktar ${cap.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}; daha fazlası faturalanamaz.`);
    if (line.unitPrice.trim() === '' || !Number.isFinite(unitPrice) || unitPrice < 0) issues.push('Birim fiyat boş veya negatif olamaz.');
    if (line.taxRate.trim() === '' || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) issues.push('KDV oranı 0–100 arasında olmalı.');
    const aggregate = billable.get(line.stockCardId);
    const card = cardById.get(line.stockCardId);
    return { ...line, card, name: card?.name ?? aggregate?.stockName ?? 'Stok kartı bulunamadı', code: card?.code ?? aggregate?.stockCode ?? line.stockCardId, unit: card?.mainUnit ?? aggregate?.unit ?? '', cap, quantityValue: q, unitPriceValue: p, taxRateValue: t, subtotal, taxAmount, total: subtotal + taxAmount, issues };
  });
  const totals = computedLines.reduce((sum, line) => ({ subtotal: sum.subtotal + line.subtotal, tax: sum.tax + line.taxAmount, total: sum.total + line.total }), { subtotal: 0, tax: 0, total: 0 });
  const usedCardIds = new Set(lines.map((line) => line.stockCardId));
  const addLine = (stockCardId: string) => {
    const card = cardById.get(stockCardId);
    if (!card) return;
    if (linked) { setLineNotice('İrsaliyeye bağlı faturada yalnızca sevk edilen ürünler faturalanır. Ek ürün için irsaliye bağlantısını kaldırın.'); return; }
    if (usedCardIds.has(stockCardId)) { setLineNotice(`${card.code} zaten faturada; miktarı mevcut satırdan güncelleyin.`); return; }
    setLines((current) => [...current, { key: lineKey(stockCardId), stockCardId, quantity: '1', unitPrice: String(card.salesPrice ?? 0), taxRate: String(card.vatRate ?? 20), origin: 'manual' }]);
    setLineNotice('');
  };
  const updateLine = (key: string, patch: Partial<WholesaleDraftLine>) => setLines((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item));
  const validLines = computedLines.length > 0 && computedLines.every((line) => line.issues.length === 0 && (line.origin === 'shipment' ? Boolean(billable.get(line.stockCardId)) : Boolean(line.card)));
  const submit = (values: WholesaleFormValues) => {
    if (!validLines || !accounts.some((account) => account.id === values.accountId && account.active)) return;
    onSubmit({
      accountId: values.accountId,
      ...(linked ? { shipmentIds: selectedShipments.map((shipment) => shipment.id) } : {}),
      invoiceDate: values.invoiceDate,
      dueDate: values.dueDate,
      lines: computedLines.map((line) => ({ stockCardId: line.stockCardId, quantity: line.quantityValue, unitPrice: line.unitPriceValue, taxRate: line.taxRateValue })),
      notes: values.notes.trim() || null,
    });
  };
  const fmtQty = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: 4 });

  return <Form {...form}><form className="space-y-4" onSubmit={form.handleSubmit(submit)} data-testid="form-wholesale-invoice">
    <AutoNumberNote />
    {preselectNotice ? <p className={cn('rounded-md border px-3 py-2 text-xs', preselectNotice.tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')} role="status" data-testid="text-wholesale-preselect">{preselectNotice.text}</p> : null}
    <div className="grid gap-3 sm:grid-cols-3">
      <FormField control={form.control} name="accountId" rules={{ required: 'Aktif müşteri seçin.' }} render={({ field }) => <FormItem><FormLabel>Müşteri hesabı</FormLabel><FormControl><select name={field.name} ref={field.ref} onBlur={field.onBlur} value={field.value} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" disabled={pending} onChange={(event) => changeAccount(event.target.value)} data-testid="select-wholesale-invoice-account"><option value="">{accounts.length ? 'Müşteri seçin' : 'Aktif müşteri yok'}</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="invoiceDate" rules={dateRule('Fatura tarihi')} render={({ field }) => <FormItem><FormLabel>Fatura tarihi</FormLabel><FormControl><Input {...field} type="date" data-testid="input-wholesale-invoice-date" /></FormControl><FormMessage /></FormItem>} />
      <FormField control={form.control} name="dueDate" rules={dueDateRule(() => form.getValues('invoiceDate'))} render={({ field }) => <FormItem><FormLabel>Vade tarihi</FormLabel><FormControl><Input {...field} type="date" data-testid="input-wholesale-invoice-due-date" /></FormControl><FormMessage /></FormItem>} />
    </div>

    <section className="rounded-lg border border-border bg-slate-50/70" aria-label="Sevk irsaliyesi bağlantısı" data-testid="section-wholesale-shipments">
      <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2"><Truck className="size-4 text-primary" /><div><p className="text-xs font-semibold text-[#18324c]">Faturalanacak irsaliyeler</p><p className="text-[10px] text-muted-foreground">Aynı müşteriye ait, kalan miktarı olan sevkler · en fazla {MAX_LINKED_SHIPMENTS} · seçmezseniz manuel toptan fatura</p></div></div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-sky-200" data-testid="text-selected-shipment-count">{selectedShipments.length} seçili</span>
          <Button type="button" variant="outline" className="h-7 px-2 text-[10px]" disabled={pending || !availableShipments.length || selectedShipments.length === Math.min(availableShipments.length, MAX_LINKED_SHIPMENTS)} onClick={selectAllShipments} data-testid="button-select-all-shipments">Tümünü seç</Button>
          <Button type="button" variant="ghost" className="h-7 px-2 text-[10px]" disabled={pending || !selectedShipments.length} onClick={clearShipments} data-testid="button-clear-shipments">Temizle</Button>
        </div>
      </div>
      {!accountId ? <p className="p-3 text-[11px] text-muted-foreground" data-testid="text-wholesale-select-account-first">Önce müşteri seçin; ardından bu müşteriye yapılmış faturalanmamış sevkler listelenir.</p>
        : availableShipments.length === 0 ? <div className="p-3 text-[11px] text-muted-foreground" data-testid="text-wholesale-no-shipments"><p className="font-semibold text-[#18324c]">Faturalanabilir irsaliye yok</p><p className="mt-0.5">{customerShipments.length ? `Bu müşterinin ${customerShipments.length} irsaliyesi tamamen faturalanmış veya taslak faturalarda ayrılmış.` : 'Bu müşteri için kayıtlı sevk irsaliyesi bulunamadı.'} Manuel toptan fatura ile devam edebilirsiniz.</p></div>
        : <div className="max-h-56 overflow-auto">
          <table className="w-full min-w-[520px] text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-100 text-[9px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="w-8 px-3 py-2" /><th className="px-2 py-2">İrsaliye</th><th className="px-2 py-2">Tarih</th><th className="px-2 py-2">Kalan faturalanabilir</th><th className="px-2 py-2">Durum</th></tr></thead>
            <tbody className="divide-y divide-border bg-white">{availableShipments.map((shipment) => {
              const checked = selectedShipmentIds.includes(shipment.id);
              const remaining = (shipment.billableItems ?? []).filter((item) => item.remainingQuantity > 0);
              return <tr key={shipment.id} className={cn('cursor-pointer hover:bg-sky-50/50', checked && 'bg-sky-50/70')} onClick={() => !pending && toggleShipment(shipment.id)} data-testid={`row-invoice-shipment-${shipment.id}`}>
                <td className="px-3 py-2"><input type="checkbox" className="size-4 accent-[#237ca8]" checked={checked} disabled={pending} onClick={(event) => event.stopPropagation()} onChange={() => toggleShipment(shipment.id)} aria-label={`${shipment.shipmentNumber} irsaliyesini seç`} data-testid={`checkbox-invoice-shipment-${shipment.id}`} /></td>
                <td className="px-2 py-2 font-mono font-semibold text-[#18324c]">{shipment.shipmentNumber}</td>
                <td className="whitespace-nowrap px-2 py-2">{formatDate(shipment.shipmentDate)}</td>
                <td className="px-2 py-2 text-muted-foreground">{remaining.map((item) => `${item.stockCode} ${fmtQty(item.remainingQuantity)} ${item.unit}`).join(' · ')}</td>
                <td className="px-2 py-2"><ShipmentBillingBadge shipment={shipment} /></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {linked ? <p className="border-t border-border px-3 py-2 text-[10px] text-muted-foreground" data-testid="text-wholesale-allocation">Miktarlar seçili irsaliyelere sunucuda sabit sırayla dağıtılır. Fatura kaydı, kesilmesi veya iptali stok hareketi oluşturmaz; stok sevkiyat onayında düşmüştür.</p> : null}
    </section>

    <section className="overflow-hidden rounded-lg border border-border" aria-label="Fatura ürün kalemleri">
      <div className="flex flex-col gap-2 border-b border-border bg-slate-50/70 p-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-xs font-semibold text-[#18324c]">Fatura kalemleri</p><p className="mt-0.5 text-[10px] text-muted-foreground">{linked ? 'İrsaliyelerden gelen miktarı azaltabilir, fiyat ve KDV oranını düzenleyebilirsiniz.' : 'Stok kartından ürün seçin; miktar, fiyat ve KDV oranını satırda düzenleyin.'}</p></div>
        <div className="flex gap-2">
          <select className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-[11px] sm:w-64" value="" onChange={(event) => { if (event.target.value) addLine(event.target.value); }} disabled={pending || !cards.length || linked} data-testid="select-wholesale-stock-card">
            <option value="">{linked ? 'İrsaliyeli faturada kapalı' : cards.length ? 'Stok kartı seçerek ekle' : 'Stok kartı bulunamadı'}</option>
            {cards.map((card) => <option key={card.id} value={card.id} disabled={usedCardIds.has(card.id)}>{card.code} · {card.name}</option>)}
          </select>
          <Button type="button" variant="outline" className="h-8 px-2.5 text-[11px]" onClick={() => { const first = cards.find((card) => !usedCardIds.has(card.id)); if (first) addLine(first.id); }} disabled={pending || linked || !cards.some((card) => !usedCardIds.has(card.id))} data-testid="button-add-wholesale-line"><Plus className="size-3.5" /> Satır ekle</Button>
        </div>
      </div>
      {computedLines.length === 0 ? <div className="grid min-h-28 place-items-center p-4 text-center" data-testid="empty-wholesale-lines"><div><p className="text-xs font-semibold text-[#18324c]">Henüz ürün kalemi yok</p><p className="mt-1 text-[10px] text-muted-foreground">İrsaliye seçin veya stok kartından ürün ekleyin.</p></div></div> : <>
        <div className="hidden grid-cols-[minmax(150px,1.6fr)_110px_110px_80px_110px_30px] gap-2 bg-slate-100/70 px-3 py-2 text-[9px] font-bold uppercase tracking-wide text-muted-foreground md:grid"><span>Ürün</span><span>Miktar</span><span>Birim fiyat</span><span>KDV %</span><span className="text-right">Satır toplamı</span><span /></div>
        <div className="divide-y divide-border">
          {computedLines.map((line, index) => <div key={line.key} className="grid gap-2 p-3 md:grid-cols-[minmax(150px,1.6fr)_110px_110px_80px_110px_30px] md:items-center" data-testid={`row-wholesale-invoice-line-${index}`}>
            <div className="min-w-0"><p className="truncate text-xs font-semibold text-[#18324c]">{line.name}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{line.code}{line.unit ? ` · ${line.unit}` : ''}{line.origin === 'shipment' ? <span className="ml-1 rounded bg-sky-100 px-1 text-[9px] font-semibold text-sky-800" data-testid={`badge-wholesale-line-source-${index}`}>İrsaliyeden · kalan {fmtQty(line.cap ?? 0)}</span> : null}</p></div>
            <label className="text-[9px] font-semibold text-muted-foreground md:hidden">Miktar</label><Input type="number" min="0.0001" max={line.cap} step="0.0001" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} aria-label={`Miktar ${line.name}`} data-testid={`input-wholesale-line-quantity-${index}`} />
            <label className="text-[9px] font-semibold text-muted-foreground md:hidden">Birim fiyat</label><Input type="number" min="0" step="0.0001" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} aria-label={`Birim fiyat ${line.name}`} data-testid={`input-wholesale-line-price-${index}`} />
            <label className="text-[9px] font-semibold text-muted-foreground md:hidden">KDV %</label><Input type="number" min="0" max="100" step="0.01" value={line.taxRate} onChange={(event) => updateLine(line.key, { taxRate: event.target.value })} aria-label={`KDV oranı ${line.name}`} data-testid={`input-wholesale-line-tax-${index}`} />
            <div className="flex items-center justify-between text-xs font-bold text-[#18324c] md:justify-end" data-testid={`text-wholesale-line-total-${index}`}><span className="text-[9px] font-medium text-muted-foreground md:hidden">Satır toplamı</span>{formatMoney(line.total)}</div>
            <Button type="button" variant="ghost" size="icon" className="size-7 justify-self-end text-muted-foreground hover:text-red-700" aria-label={`${line.name} satırını kaldır`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} data-testid={`button-remove-wholesale-line-${index}`}><Trash2 className="size-3.5" /></Button>
            {line.issues.length ? <p className="text-[10px] text-red-700 md:col-span-6" data-testid={`text-wholesale-line-error-${index}`}>{line.issues.join(' ')}</p> : null}
          </div>)}
        </div>
      </>}
      {lineNotice ? <p className="border-t border-border bg-amber-50/70 px-3 py-2 text-[10px] text-amber-800" role="status" data-testid="text-wholesale-line-notice">{lineNotice}</p> : null}
      <div className="grid gap-2 border-t border-border bg-slate-50/70 p-3 sm:grid-cols-3">
        <div><p className="text-[10px] text-muted-foreground">Ara toplam</p><p className="mt-0.5 text-sm font-semibold text-[#18324c]" data-testid="text-wholesale-subtotal">{formatMoney(totals.subtotal)}</p></div>
        <div><p className="text-[10px] text-muted-foreground">KDV toplamı</p><p className="mt-0.5 text-sm font-semibold text-[#18324c]" data-testid="text-wholesale-tax-total">{formatMoney(totals.tax)}</p></div>
        <div className="sm:text-right"><p className="text-[10px] font-semibold text-muted-foreground">Genel toplam</p><p className="mt-0.5 text-lg font-bold text-primary" data-testid="text-wholesale-grand-total">{formatMoney(totals.total)}</p></div>
      </div>
    </section>
    <FormField control={form.control} name="notes" render={({ field }) => <FormItem><FormLabel>Notlar <span className="font-normal text-muted-foreground">(opsiyonel)</span></FormLabel><FormControl><Textarea {...field} rows={2} data-testid="input-wholesale-invoice-notes" /></FormControl><FormMessage /></FormItem>} />
    {!cards.length ? <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" data-testid="text-wholesale-no-stock-cards">Ürün satırı eklemek için önce stok kartlarının yüklenmesi gerekir.</p> : null}
    {serverError ? <p className="text-xs text-red-600" role="alert" data-testid="text-invoice-form-error">{serverError}</p> : null}
    <DialogFooter><PrimaryButton type="submit" disabled={pending || !selectedAccount?.active || !validLines} data-testid="button-save-wholesale-invoice">{pending ? 'Kaydediliyor...' : linked ? `${selectedShipments.length} irsaliyeyi taslak faturaya bağla` : 'Taslak faturayı kaydet'}</PrimaryButton></DialogFooter>
  </form></Form>;
}

const invoiceStatusLabels: Record<InvoiceStatus, string> = { draft: 'Taslak', issued: 'Kesildi', paid: 'Ödendi', cancelled: 'İptal' };
const invoiceTransitions: Record<InvoiceStatus, InvoiceStatus[]> = { draft: ['issued', 'cancelled'], issued: ['paid', 'cancelled'], paid: [], cancelled: [] };
const invoiceActionLabels: Record<InvoiceStatus, string> = { draft: 'Taslağa al', issued: 'Kes', paid: 'Ödendi', cancelled: 'İptal et' };
const isDraftNumber = (value: string) => value.toUpperCase().startsWith('TASLAK-');

function InvoiceNumberCell({ invoice, draftNumber }: { invoice: Invoice; draftNumber: boolean }) {
  if (draftNumber) return <div data-testid={`text-invoice-number-${invoice.id}`}>
    <span className="inline-flex items-center gap-1 rounded border border-dashed border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">Taslak · numara yok</span>
    <p className="mt-0.5 max-w-[150px] truncate font-mono text-[10px] text-muted-foreground" title={invoice.invoiceNumber}>{invoice.invoiceNumber}</p>
  </div>;
  return <div data-testid={`text-invoice-number-${invoice.id}`}>
    <p className="font-mono font-bold text-primary">{invoice.invoiceNumber}</p>
    <p className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{invoice.automaticNumber ? 'Otomatik mali no' : 'Manuel belge no'}</p>
  </div>;
}

function DocumentWorkflowCard({ icon, title, detail, count, href, action, testId }: {
  icon: ReactNode;
  title: string;
  detail: string;
  count: string;
  href: string;
  action: string;
  testId: string;
}) {
  return <Card className="border-border shadow-none transition-colors hover:border-sky-200" data-testid={testId}>
    <CardContent className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#eaf4f7] text-[#217392]" aria-hidden="true">{icon}</span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{count} kayıt</span>
      </div>
      <h3 className="mt-3 text-sm font-bold text-[#18324c]">{title}</h3>
      <p className="mt-1 min-h-10 text-xs leading-5 text-muted-foreground">{detail}</p>
      <Link href={href} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline" data-testid={`${testId}-link`}>
        {action}<ArrowRight className="size-3.5" />
      </Link>
    </CardContent>
  </Card>;
}

function documentCount(isLoading: boolean, isError: boolean, count: number) {
  return isLoading ? '…' : isError ? '—' : count.toLocaleString('tr-TR');
}

export function InvoicesPage() {
  const client = useQueryClient();
  const [section, setSection] = useState<'sales' | 'warehouse'>('sales');
  const [salesTab, setSalesTab] = useState<'invoices' | 'shipments'>('invoices');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | InvoiceStatus>('all');
  const [accountId, setAccountId] = useState('all');
  const [dialog, setDialog] = useState(false);
  const [invoiceMode, setInvoiceMode] = useState<'wholesale' | 'order'>('wholesale');
  const [feedback, setFeedback] = useState<string>();
  const [errorFeedback, setErrorFeedback] = useState<string>();
  const [dialogKey, setDialogKey] = useState(0);
  const [pendingInvoiceId, setPendingInvoiceId] = useState<string>();
  const searchString = useSearch();
  const [, navigate] = useLocation();
  const [preselectedShipmentId, setPreselectedShipmentId] = useState<string>();
  useEffect(() => {
    const id = new URLSearchParams(searchString).get('shipmentId')?.trim();
    if (!id) return;
    setSection('sales'); setSalesTab('invoices'); setInvoiceMode('wholesale');
    setPreselectedShipmentId(id); setErrorFeedback(undefined); setDialogKey((key) => key + 1); setDialog(true);
  }, [searchString]);
  const openCreate = () => { setInvoiceMode('wholesale'); setErrorFeedback(undefined); setDialogKey((key) => key + 1); setDialog(true); };
  const params = useMemo(() => ({ search: search.trim() || undefined, status: status === 'all' ? undefined : status, accountId: accountId === 'all' ? undefined : accountId }), [search, status, accountId]);
  const invoices = useGetInvoices(params);
  const accounts = useGetAccounts();
  const orders = useGetOrders();
  const shipments = useGetShipments();
  const stockCards = useGetStockCards();
  const create = useCreateInvoice();
  const createWholesale = useCreateWholesaleInvoice();
  const update = useUpdateInvoice();
  const activeCustomerAccounts = useMemo(() => accounts.data?.filter((account) => account.active && account.type === 'customer') ?? [], [accounts.data]);
  const allInvoices = useGetInvoices();
  const stockMovements = useGetStockMovements();
  const warehouses = useGetWarehouses();
  const invoiceRows = allInvoices.data ?? [];
  const movementRows = stockMovements.data ?? [];
  const invoiceCount = invoiceRows.length;
  const draftCount = invoiceRows.filter((invoice) => invoice.status === 'draft').length;
  const issuedCount = invoiceRows.filter((invoice) => invoice.status === 'issued').length;
  const paidCount = invoiceRows.filter((invoice) => invoice.status === 'paid').length;
  const cancelledCount = invoiceRows.filter((invoice) => invoice.status === 'cancelled').length;
  const receiptCount = movementRows.filter((movement) => movement.movementType === 'receipt').length;
  const issueCount = movementRows.filter((movement) => movement.movementType === 'issue').length;
  const transferCount = movementRows.filter((movement) => movement.movementType === 'transfer').length;
  const invoicedOrderIds = useMemo(() => new Set(allInvoices.data?.map((invoice) => invoice.orderId) ?? []), [allInvoices.data]);
  const eligibleOrders = useMemo(() => {
    if (!orders.data || !allInvoices.data) return [];
    return orders.data.filter((order) => {
    if (order.status === 'cancelled' || invoicedOrderIds.has(order.id)) return false;
    if (order.customerAccountId) return activeCustomerAccounts.some((account) => account.id === order.customerAccountId);
    return activeCustomerAccounts.some((account) => account.name.trim().toLocaleLowerCase('tr-TR') === order.customerName.trim().toLocaleLowerCase('tr-TR'));
    });
  }, [orders.data, allInvoices.data, activeCustomerAccounts, invoicedOrderIds]);
  const invalidateDocuments = (accountIdToRefresh: string) => {
    void client.invalidateQueries({ queryKey: getGetInvoicesQueryKey() });
    void client.invalidateQueries({ queryKey: getGetAccountsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetAccountMovementsQueryKey(accountIdToRefresh) });
    void client.invalidateQueries({ queryKey: getGetOrdersQueryKey() });
    void client.invalidateQueries({ queryKey: getGetReportsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetShipmentsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() });
  };
  const closeDialog = () => {
    setDialog(false);
    if (preselectedShipmentId) { setPreselectedShipmentId(undefined); navigate('/invoices', { replace: true }); }
  };
  const save = (body: InvoiceInput) => {
    setFeedback(undefined); setErrorFeedback(undefined);
    create.mutate({ data: body }, { onSuccess: (invoice) => { invalidateDocuments(body.accountId); closeDialog(); setFeedback(`Taslak fatura oluşturuldu (${invoice.invoiceNumber}). Mali numara, fatura kesildiğinde atanır.`); }, onError: (error) => setErrorFeedback(errorText(error)) });
  };
  const saveWholesale = (body: WholesaleInvoiceInput) => {
    setFeedback(undefined); setErrorFeedback(undefined);
    createWholesale.mutate({ data: body }, { onSuccess: (invoice) => {
      invalidateDocuments(body.accountId);
      closeDialog();
      const linkedCount = body.shipmentIds?.length ?? 0;
      setFeedback(linkedCount ? `${linkedCount} irsaliyeye bağlı taslak fatura oluşturuldu; kalan miktarlar taslak için ayrıldı.` : `Toptan taslak fatura oluşturuldu (${invoice.invoiceNumber}).`);
    }, onError: (error) => setErrorFeedback(errorText(error)) });
  };
  const changeStatus = (invoice: Invoice, next: InvoiceStatus) => {
    if (invoice.status === next || !(invoiceTransitions[invoice.status] ?? []).includes(next)) return;
    const prompts: Partial<Record<InvoiceStatus, string>> = {
      issued: `${invoice.invoiceNumber} kesinleştirilecek.${invoice.automaticNumber && isDraftNumber(invoice.invoiceNumber) ? ' Yıllık sıradaki FVS numarası atanacak ve geri alınamaz.' : ''} Belge GİB'e gönderilmez. Devam edilsin mi?`,
      cancelled: `${invoice.invoiceNumber} iptal edilecek. İrsaliye ayrımları serbest kalır; stok değişmez. Devam edilsin mi?`,
      paid: `${invoice.invoiceNumber} ödendi olarak işaretlenecek. Devam edilsin mi?`,
    };
    if (prompts[next] && !window.confirm(prompts[next])) return;
    setFeedback(undefined); setErrorFeedback(undefined);
    setPendingInvoiceId(invoice.id);
    update.mutate({ id: invoice.id, data: { status: next } }, { onSuccess: (updated) => { invalidateDocuments(invoice.accountId); setFeedback(next === 'issued' ? `Fatura kesildi: ${updated.invoiceNumber}.` : `${updated.invoiceNumber} durumu ${invoiceStatusLabels[next]} olarak güncellendi.`); }, onError: (error) => setErrorFeedback(errorText(error)), onSettled: () => setPendingInvoiceId(undefined) });
  };
  return <div className="animate-rise space-y-4" data-testid="invoice-warehouse-management">
    <PageHeading eyebrow="Ticari belgeler" title="Fatura / Depo Yönetimi" description="Satış faturalarını, sevkiyat irsaliyelerini ve depo hareketlerini tek merkezden yönetin." action={section === 'sales' && salesTab === 'invoices' ? <PrimaryButton onClick={openCreate} data-testid="button-create-invoice"><FilePlus2 className="size-3.5" /> Yeni fatura</PrimaryButton> : null} />
    <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-lg border border-border bg-slate-100/80 p-1" role="tablist" aria-label="Belge grubu">
      <button type="button" role="tab" aria-selected={section === 'sales'} aria-controls="document-sales-panel" onClick={() => setSection('sales')} className={cn('inline-flex shrink-0 items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors', section === 'sales' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')} data-testid="tab-document-sales">Satış <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">{documentCount(allInvoices.isLoading || shipments.isLoading, allInvoices.isError || shipments.isError, invoiceCount + (shipments.data?.length ?? 0))}</span></button>
      <button type="button" role="tab" aria-selected={section === 'warehouse'} aria-controls="document-warehouse-panel" onClick={() => setSection('warehouse')} className={cn('inline-flex shrink-0 items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors', section === 'warehouse' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')} data-testid="tab-document-warehouse">Depo <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">{documentCount(stockMovements.isLoading, stockMovements.isError, movementRows.length)}</span></button>
    </div>
    {section === 'sales' ? <section id="document-sales-panel" role="tabpanel" aria-label="Satış belgeleri">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
        <ReportMetric label="Satış faturası" value={documentCount(allInvoices.isLoading, allInvoices.isError, invoiceCount)} caption="Tüm kayıtlar" testId="metric-management-invoices" />
        <ReportMetric label="Taslak" value={documentCount(allInvoices.isLoading, allInvoices.isError, draftCount)} caption="Düzenleme bekleyen" tone="amber" testId="metric-management-invoice-drafts" />
        <ReportMetric label="Kesildi" value={documentCount(allInvoices.isLoading, allInvoices.isError, issuedCount)} caption="Fatura durumu" testId="metric-management-invoice-issued" />
        <ReportMetric label="Ödendi" value={documentCount(allInvoices.isLoading, allInvoices.isError, paidCount)} caption="Fatura durumu" tone="teal" testId="metric-management-invoice-paid" />
        <ReportMetric label="İptal" value={documentCount(allInvoices.isLoading, allInvoices.isError, cancelledCount)} caption="Fatura durumu" tone="red" testId="metric-management-invoice-cancelled" />
        <ReportMetric label="Satış irsaliyesi" value={documentCount(shipments.isLoading, shipments.isError, shipments.data?.length ?? 0)} caption="Sevkiyat kayıtları" testId="metric-management-shipments" />
      </div>
      <div className="mt-4 flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Satış belge türü">
        <button type="button" role="tab" aria-selected={salesTab === 'invoices'} aria-controls="sales-invoices-panel" onClick={() => setSalesTab('invoices')} className={cn('inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold', salesTab === 'invoices' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')} data-testid="tab-sales-invoices">Satış faturaları <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">{documentCount(allInvoices.isLoading, allInvoices.isError, invoiceCount)}</span></button>
        <button type="button" role="tab" aria-selected={salesTab === 'shipments'} aria-controls="sales-shipments-panel" onClick={() => setSalesTab('shipments')} className={cn('inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold', salesTab === 'shipments' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')} data-testid="tab-sales-shipments">Satış irsaliyeleri <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">{documentCount(shipments.isLoading, shipments.isError, shipments.data?.length ?? 0)}</span></button>
      </div>
      {salesTab === 'invoices' ? <div id="sales-invoices-panel" role="tabpanel" aria-label="Satış faturaları" className="pt-3">
    <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-5 text-amber-900" data-testid="text-gib-notice"><CircleAlert className="mt-0.5 size-3.5 shrink-0" /><p><b>GİB'e resmi gönderim yapılmaz.</b> Bu ekran faturayı iç kayıt olarak numaralandırır ve izler; e-Fatura / e-Arşiv entegrasyonu henüz uygulanmadı. Taslaklar mali numara tüketmez, kesilen fatura yıllık FVS numarası alır.</p></div>
    <Feedback message={feedback} /><div className="mt-2"><Feedback message={errorFeedback} tone="error" /></div>
    <Card className="border-border shadow-none"><CardHeader className="border-b border-border p-3"><div className="flex flex-wrap gap-2"><div className="relative min-w-[220px] flex-1"><Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><Input className="legacy-input pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Fatura no, cari, sipariş veya irsaliye ara" data-testid="input-search-invoices" /></div><select className="legacy-input min-w-32 px-3" value={status} onChange={(event) => setStatus(event.target.value as 'all' | InvoiceStatus)} data-testid="select-filter-invoice-status"><option value="all">Tüm durumlar</option><option value="draft">Taslak</option><option value="issued">Kesildi</option><option value="paid">Ödendi</option><option value="cancelled">İptal</option></select><select className="legacy-input min-w-40 px-3" value={accountId} onChange={(event) => setAccountId(event.target.value)} data-testid="select-filter-invoice-account"><option value="all">Tüm cariler</option>{accounts.data?.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></div></CardHeader><CardContent className="p-0">
      {invoices.isLoading ? <div className="p-3"><LoadingBlock /></div> : invoices.isError ? <div className="p-3"><ErrorBlock onRetry={() => void invoices.refetch()} /></div> : !invoices.data?.length ? <div className="p-3"><EmptyState title="Fatura bulunamadı" detail={search || status !== 'all' || accountId !== 'all' ? 'Filtreleri değiştirip tekrar deneyin.' : 'Aktif müşteri hesabı seçerek toptan taslak oluşturabilir veya gerçek bir siparişe bağlı fatura hazırlayabilirsiniz.'} action={<PrimaryButton onClick={openCreate} data-testid="button-empty-create-invoice"><FilePlus2 className="size-3.5" /> Fatura oluştur</PrimaryButton>} /></div> : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="legacy-table-head"><tr><th className="px-3 py-2.5">Fatura</th><th className="px-3 py-2.5">Cari</th><th className="px-3 py-2.5">Sipariş / ürün</th><th className="px-3 py-2.5">Tarih</th><th className="px-3 py-2.5">Tutar</th><th className="px-3 py-2.5">Durum</th><th className="px-3 py-2.5 text-right">İşlem</th></tr></thead><tbody className="divide-y divide-border">{invoices.data.map((invoice) => {
        const products = invoice.lines?.length ? invoice.lines.map((line) => `${line.productName} · ${line.quantity.toLocaleString('tr-TR')} ${line.unit}`).join(' / ') : `${invoice.productName} · ${invoice.quantity.toLocaleString('tr-TR')}`;
        const linkedShipments = invoice.shipments?.length ? invoice.shipments : invoice.shipmentId && invoice.shipmentNumber ? [{ id: invoice.shipmentId, shipmentNumber: invoice.shipmentNumber }] : [];
        const draftNumber = isDraftNumber(invoice.invoiceNumber);
        const transitions = invoiceTransitions[invoice.status] ?? [];
        const busy = pendingInvoiceId === invoice.id;
        return <tr key={invoice.id} className="group align-top hover:bg-sky-50/35" data-testid={`row-invoice-${invoice.id}`}>
          <td className="px-3 py-3"><InvoiceNumberCell invoice={invoice} draftNumber={draftNumber} /><p className="mt-0.5 text-[10px] text-muted-foreground">Vade {formatDate(invoice.dueDate)}</p></td>
          <td className="px-3 py-3 font-medium">{invoice.accountName}</td>
          <td className="max-w-[360px] px-3 py-3">
            {invoice.orderNumber ? <p data-testid={`text-invoice-order-${invoice.id}`}>Sipariş <span className="font-mono font-semibold">{invoice.orderNumber}</span></p> : null}
            {linkedShipments.length ? <div className="flex flex-wrap items-center gap-1" data-testid={`text-invoice-shipments-${invoice.id}`}><span className="text-[10px] text-muted-foreground">İrsaliye</span>{linkedShipments.map((item) => <Link key={item.id} href="/shipments" className="rounded border border-sky-200 bg-sky-50 px-1.5 font-mono text-[10px] font-semibold text-sky-800 hover:underline" data-testid={`link-invoice-shipment-${invoice.id}-${item.id}`}>{item.shipmentNumber}</Link>)}</div> : null}
            {!invoice.orderNumber && !linkedShipments.length ? <p className="text-muted-foreground">Doğrudan toptan fatura</p> : null}
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={products}>{products}</p>
          </td>
          <td className="whitespace-nowrap px-3 py-3">{formatDate(invoice.invoiceDate)}</td>
          <td className="whitespace-nowrap px-3 py-3 font-bold" data-testid={`text-invoice-total-${invoice.id}`}>{formatMoney(invoice.totalAmount)}</td>
          <td className="px-3 py-3"><StatusBadge value={invoice.status} /></td>
          <td className="px-3 py-3"><div className="flex flex-wrap justify-end gap-1">{transitions.length ? transitions.map((next) => <Button key={next} type="button" variant="outline" disabled={update.isPending} className={cn('h-7 px-2 text-[10px]', next === 'cancelled' && 'border-red-200 text-red-700 hover:bg-red-50', next === 'issued' && 'border-sky-300 text-sky-800 hover:bg-sky-50', next === 'paid' && 'border-emerald-200 text-emerald-700 hover:bg-emerald-50')} onClick={() => changeStatus(invoice, next)} data-testid={`button-invoice-${next}-${invoice.id}`}>{busy ? 'İşleniyor…' : invoiceActionLabels[next]}</Button>) : <span className="text-[10px] text-muted-foreground" data-testid={`text-invoice-final-${invoice.id}`}>Son durum</span>}</div></td>
        </tr>;
      })}</tbody></table></div>}
    </CardContent></Card>
    {accounts.isError || orders.isError || allInvoices.isError ? <div className="mt-2"><ErrorBlock compact onRetry={() => { void accounts.refetch(); void orders.refetch(); void allInvoices.refetch(); }} /></div> : null}
      </div> : <Card className="mt-3 border-border shadow-none" data-testid="sales-shipments-hub">
        <CardHeader className="flex-row items-start gap-3 border-b border-border p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#eaf4f7] text-primary"><FilePlus2 className="size-5" /></span>
          <div><CardTitle className="text-sm text-[#18324c]">Satış irsaliyeleri</CardTitle><p className="mt-1 text-xs text-muted-foreground">Sevkiyat kayıtlarını, taslakları ve yazdırılabilir irsaliye geçmişini mevcut Sevkiyat ekranında yönetin.</p></div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-xs"><span className="font-bold text-primary">{documentCount(shipments.isLoading, shipments.isError, shipments.data?.length ?? 0)}</span> kayıtlı sevkiyat / irsaliye</p>
          {shipments.isError ? <ErrorBlock onRetry={() => void shipments.refetch()} /> : null}
          <Link href="/shipments" className="inline-flex min-h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90" data-testid="link-open-sales-shipments">Sevkiyat ekranını aç <ArrowRight className="size-3.5" /></Link>
        </CardContent>
      </Card>}
    </section> : <section id="document-warehouse-panel" role="tabpanel" aria-label="Depo hareketleri">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <ReportMetric label="Hareket kaydı" value={documentCount(stockMovements.isLoading, stockMovements.isError, movementRows.length)} caption="Tüm kayıtlar" testId="metric-management-movements" />
        <ReportMetric label="Depo transferi" value={documentCount(stockMovements.isLoading, stockMovements.isError, transferCount)} caption="Depolar arası" testId="metric-management-transfers" />
        <ReportMetric label="Ambar girişi" value={documentCount(stockMovements.isLoading, stockMovements.isError, receiptCount)} caption="Stok giriş hareketleri" tone="teal" testId="metric-management-receipts" />
        <ReportMetric label="Ambar çıkışı" value={documentCount(stockMovements.isLoading, stockMovements.isError, issueCount)} caption="Stok çıkış hareketleri" tone="amber" testId="metric-management-issues" />
        <ReportMetric label="Depo" value={documentCount(warehouses.isLoading, warehouses.isError, warehouses.data?.length ?? 0)} caption="Tanımlı depolar" testId="metric-management-warehouses" />
      </div>
      {stockMovements.isError || warehouses.isError ? <div className="mt-3"><ErrorBlock onRetry={() => { void stockMovements.refetch(); void warehouses.refetch(); }} /></div> : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <DocumentWorkflowCard icon={<ArrowLeftRight className="size-4" />} title="Depo transferi" detail="Stok miktarını bir depodan diğerine aktarın." count={documentCount(stockMovements.isLoading, stockMovements.isError, transferCount)} href="/stock?view=movements&action=transfer" action="Transfer oluştur" testId="card-document-transfer" />
        <DocumentWorkflowCard icon={<ArrowDownToLine className="size-4" />} title="Ambar girişi" detail="Depoya giren miktar ve birim maliyet kaydını oluşturun." count={documentCount(stockMovements.isLoading, stockMovements.isError, receiptCount)} href="/stock?view=movements&action=receipt" action="Giriş oluştur" testId="card-document-receipt" />
        <DocumentWorkflowCard icon={<ArrowUpFromLine className="size-4" />} title="Ambar çıkışı" detail="Depodan çıkan stok miktarını ve hareket nedenini kaydedin." count={documentCount(stockMovements.isLoading, stockMovements.isError, issueCount)} href="/stock?view=movements&action=issue" action="Çıkış oluştur" testId="card-document-issue" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-white px-4 py-3">
        <div><p className="text-xs font-bold text-[#18324c]">Stok hareket geçmişi</p><p className="mt-1 text-[11px] text-muted-foreground">Bakiye, FIFO maliyeti ve tüm hareket kayıtlarını inceleyin.</p></div>
        <Link href="/stock?view=movements" className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3.5 text-xs font-semibold text-[#18324c] hover:bg-slate-50" data-testid="link-open-stock-movements">Hareketleri görüntüle <ArrowRight className="size-3.5" /></Link>
      </div>
    </section>}
    <Dialog open={dialog} onOpenChange={(open) => { if (open) setDialog(true); else closeDialog(); }}><DialogContent className="min-w-0 max-h-[92dvh] overflow-x-hidden overflow-y-auto [&>*]:min-w-0 sm:max-w-4xl"><DialogHeader><DialogTitle>Yeni taslak fatura</DialogTitle><DialogDescription>Taslak, TASLAK- geçici kimliğiyle kaydedilir; kesinleştirme ve iptal listeden yapılır.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1" role="tablist" aria-label="Fatura oluşturma türü">
        <button type="button" role="tab" aria-selected={invoiceMode === 'wholesale'} className={cn('rounded px-3 py-2 text-xs font-semibold transition-colors', invoiceMode === 'wholesale' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')} onClick={() => setInvoiceMode('wholesale')} data-testid="tab-wholesale-invoice">Toptan taslak</button>
        <button type="button" role="tab" aria-selected={invoiceMode === 'order'} className={cn('rounded px-3 py-2 text-xs font-semibold transition-colors', invoiceMode === 'order' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')} onClick={() => setInvoiceMode('order')} data-testid="tab-order-invoice">Siparişe bağlı</button>
      </div>
      {accounts.isLoading || (invoiceMode === 'order' && (orders.isLoading || allInvoices.isLoading)) || (invoiceMode === 'wholesale' && (shipments.isLoading || stockCards.isLoading)) ? <LoadingBlock rows={4} /> :
       accounts.isError || (invoiceMode === 'order' && (orders.isError || allInvoices.isError)) || (invoiceMode === 'wholesale' && (shipments.isError || stockCards.isError)) ?
       <ErrorBlock onRetry={() => { void accounts.refetch(); if (invoiceMode === 'order') { void orders.refetch(); void allInvoices.refetch(); } else { void shipments.refetch(); void stockCards.refetch(); } }} /> :
       invoiceMode === 'wholesale'
        ? <WholesaleInvoiceForm key={`w-${dialogKey}`} initialShipmentId={preselectedShipmentId} accounts={activeCustomerAccounts} cards={stockCards.data ?? []} shipments={shipments.data ?? []} pending={createWholesale.isPending} serverError={errorFeedback} onSubmit={saveWholesale} />
        : <InvoiceForm key={`o-${dialogKey}`} accounts={activeCustomerAccounts} orders={eligibleOrders} pending={create.isPending} serverError={errorFeedback} onSubmit={save} />}
    </DialogContent></Dialog>
  </div>;
}

function ReportMetric({ label, value, caption, tone = 'default', testId }: { label: string; value: string; caption: string; tone?: 'default' | 'teal' | 'amber' | 'red'; testId: string }) {
  return <Card className="border-border shadow-none" data-testid={testId}><CardContent className="p-3"><p className="control-label">{label}</p><p className={cn('mt-1 text-xl font-bold', tone === 'teal' ? 'text-emerald-700' : tone === 'amber' ? 'text-amber-700' : tone === 'red' ? 'text-red-700' : 'text-[#237ca8]')} data-testid={`${testId}-value`}>{value}</p><p className="mt-1 text-[10px] text-muted-foreground">{caption}</p></CardContent></Card>;
}

function ReportSection({ title, icon, children, testId }: { title: string; icon: ReactNode; children: ReactNode; testId: string }) {
  return <Card className="border-border shadow-none" data-testid={testId}><CardHeader className="flex-row items-center gap-2 border-b border-border p-3"><span className="text-sky-700">{icon}</span><CardTitle className="text-sm text-[#18324c]">{title}</CardTitle></CardHeader><CardContent className="p-3">{children}</CardContent></Card>;
}

function ReportsContent({ report }: { report: Reports }) {
  const statusLabels: Record<string, string> = { new: 'Yeni', planned: 'Planlandı', in_progress: 'Üretimde', ready: 'Hazır', shipped: 'Sevk edildi', cancelled: 'İptal' };
  const monthLabel = (value: string) => {
    const date = new Date(`${value}-01T12:00:00`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit' }).format(date);
  };
  const amountFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const customerBalances = report.accountBalances.filter((account) => account.accountType === 'customer');
  const supplierBalances = report.accountBalances.filter((account) => account.accountType === 'supplier' || account.accountType === 'subcontractor');
  return <div className="space-y-3" data-testid="reports-content">
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <ReportMetric label="Dönem faturası" value={formatMoney(report.finance.invoicedAmount)} caption={`${report.finance.invoiceCount.toLocaleString('tr-TR')} fatura · kesilen ve ödenen`} testId="metric-invoiced-amount" />
      <ReportMetric label="Ödenen fatura" value={formatMoney(report.finance.paidAmount)} caption="Seçili dönem toplamı" tone="teal" testId="metric-paid-amount" />
      <ReportMetric label="Açık fatura tutarı" value={formatMoney(report.finance.outstandingAmount)} caption="Dönem içindeki ödenmemiş faturalar" tone="amber" testId="metric-outstanding-amount" />
      <ReportMetric label="Aktif sipariş" value={report.orders.active.toLocaleString('tr-TR')} caption={`${report.orders.total.toLocaleString('tr-TR')} sipariş kaydı`} testId="metric-orders-total" />
    </div>
    <ReportSection title="Aylık faturalı satış" icon={<BarChart3 className="size-4" />} testId="report-monthly-sales">
      <p className="mb-3 text-[11px] text-muted-foreground">Kesilmiş ve ödenmiş faturalar; fatura tarihine göre aylık toplam. {report.from || report.to ? 'Seçili rapor dönemi.' : 'Tüm kayıt dönemi.'}</p>
      {report.sales.monthlyTotals.length ? <div className="h-[250px] w-full" data-testid="chart-monthly-invoiced-sales">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={report.sales.monthlyTotals.map((item) => ({ ...item, monthLabel: monthLabel(item.month) }))} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
            <CartesianGrid stroke="#e4edf1" vertical={false} />
            <XAxis dataKey="monthLabel" tick={{ fill: '#607387', fontSize: 11 }} tickLine={false} axisLine={false} />
            <YAxis tickFormatter={(value: number) => amountFormatter.format(value)} tick={{ fill: '#718596', fontSize: 10 }} tickLine={false} axisLine={false} width={64} />
            <Tooltip formatter={(value: number) => [formatMoney(value), 'Faturalanan']} labelFormatter={(_, payload) => payload?.[0]?.payload?.month ?? ''} contentStyle={{ borderColor: '#dce7ed', borderRadius: 8, fontSize: 12 }} />
            <Bar dataKey="invoicedAmount" name="Faturalanan" fill="#237ca8" radius={[4, 4, 0, 0]} maxBarSize={42} />
          </BarChart>
        </ResponsiveContainer>
      </div> : <p className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground" data-testid="report-monthly-sales-empty">Bu dönem için aylık fatura verisi bulunmuyor.</p>}
      {report.sales.monthlyTotals.length ? <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-2 text-[10px] text-muted-foreground">{report.sales.monthlyTotals.map((item) => <span key={item.month} data-testid={`report-monthly-sales-count-${item.month}`}>{monthLabel(item.month)} · {item.invoiceCount} fatura</span>)}</div> : null}
    </ReportSection>
    <div className="grid gap-3 xl:grid-cols-2">
      <ReportSection title="Faturalanan ürünler" icon={<PackagePlus className="size-4" />} testId="report-top-products">
        <p className="mb-2 text-[10px] text-muted-foreground">Fatura satırlarında en yüksek tutara sahip ilk 10 ürün.</p>
        {!report.sales.topProducts.length ? <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground" data-testid="report-top-products-empty">Seçili dönemde faturalanan ürün kaydı yok.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[470px] text-left text-xs"><thead className="legacy-table-head"><tr><th className="px-2 py-2">Ürün</th><th className="px-2 py-2 text-right">Miktar</th><th className="px-2 py-2 text-right">Fatura</th><th className="px-2 py-2 text-right">Tutar</th></tr></thead><tbody className="divide-y divide-border">{report.sales.topProducts.map((item) => <tr key={item.stockCardId} data-testid={`report-product-${item.stockCardId}`}><td className="px-2 py-2.5"><span className="font-mono text-[10px] text-primary">{item.stockCode}</span><span className="ml-2 font-semibold text-[#18324c]">{item.productName}</span></td><td className="px-2 py-2.5 text-right tabular-nums">{item.quantity.toLocaleString('tr-TR')}</td><td className="px-2 py-2.5 text-right tabular-nums">{item.invoiceCount.toLocaleString('tr-TR')}</td><td className="px-2 py-2.5 text-right font-bold tabular-nums">{formatMoney(item.invoicedAmount)}</td></tr>)}</tbody></table></div>}
      </ReportSection>
      <ReportSection title="Cari bakiyeler — güncel snapshot" icon={<WalletCards className="size-4" />} testId="report-account-balances">
        <p className="mb-3 text-[10px] text-muted-foreground">Bakiyeler bugünkü cari kart durumudur; seçili dönem hareketi değildir. Müşteri alacağı ile tedarikçi ve taşeron borçları ayrı gösterilir.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {([['Müşteri bakiyeleri', customerBalances, 'report-customer-balance'], ['Tedarikçi ve taşeron bakiyeleri', supplierBalances, 'report-supplier-balance']] as const).map(([title, accounts, testPrefix]) => <div key={title}>
            <h3 className="mb-2 text-xs font-bold text-[#18324c]">{title}</h3>
            {accounts.length ? <div className="divide-y divide-border">{accounts.map((account) => {
              const balanceLabel = account.accountType === 'customer'
                ? account.balance >= 0 ? 'Alacak' : 'Müşteriye borç'
                : account.accountType === 'subcontractor'
                  ? account.balance >= 0 ? 'Taşerona borç' : 'Taşerondan alacak'
                  : account.balance >= 0 ? 'Borç' : 'Tedarikçiden alacak';
              return <div key={account.accountId} className="flex items-center justify-between gap-3 py-2 text-xs" data-testid={`${testPrefix}-${account.accountId}`}><span className="min-w-0 truncate">{account.accountName}<span className="ml-2 text-[10px] font-normal text-muted-foreground">{balanceLabel}</span></span><span className="shrink-0 font-bold tabular-nums">{formatMoney(Math.abs(account.balance))}</span></div>;
            })}</div> : <p className="rounded border border-dashed border-border px-3 py-4 text-center text-[11px] text-muted-foreground" data-testid={`${testPrefix}-empty`}>Güncel bakiyesi olan hesap bulunmuyor.</p>}
          </div>)}
        </div>
      </ReportSection>
    </div>
    <div className="grid gap-3 xl:grid-cols-2">
      <ReportSection title="Satın alma kaynaklı stok girişleri" icon={<ArrowDownLeft className="size-4" />} testId="report-purchase-receipts">
        <div className="mb-3 grid grid-cols-3 gap-2"><div><p className="control-label">Giriş hareketi</p><p className="text-sm font-bold" data-testid="report-purchase-movement-count">{report.purchasing.purchaseMovementCount.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Giriş miktarı</p><p className="text-sm font-bold" data-testid="report-receipt-quantity">{report.purchasing.receiptQuantity.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Kaydedilen maliyet</p><p className="text-sm font-bold" data-testid="report-recorded-purchase-cost">{formatMoney(report.purchasing.recordedCost)}</p></div></div>
        {report.purchasing.uncostedMovementCount ? <p className="mb-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] text-amber-800" data-testid="report-uncosted-purchase-movements">{report.purchasing.uncostedMovementCount} stok giriş hareketinde maliyet kaydı yok.</p> : null}
        <p className="mb-2 text-[10px] text-muted-foreground">Satın alma faturasıyla kaydedilen fiilî stok girişleri; cari borç veya tedarikçi faturası değildir.</p>
        {report.purchasing.latestPurchaseMovements.length ? <div className="overflow-x-auto"><table className="w-full min-w-[500px] text-left text-xs"><thead className="legacy-table-head"><tr><th className="px-2 py-2">Son 10 hareket · tarih / ürün</th><th className="px-2 py-2 text-right">Miktar</th><th className="px-2 py-2 text-right">Giriş maliyeti</th><th className="px-2 py-2 text-right">Güncel alış fiyatı</th></tr></thead><tbody className="divide-y divide-border">{report.purchasing.latestPurchaseMovements.map((item, index) => <tr key={`${item.stockCardId}-${item.movementDate}-${index}`} data-testid={`report-purchase-movement-${index}`}><td className="px-2 py-2"><span className="block text-[10px] text-muted-foreground">{formatDate(item.movementDate)}</span><span className="font-semibold">{item.stockCode} · {item.productName}</span></td><td className="px-2 py-2 text-right tabular-nums">{item.quantity.toLocaleString('tr-TR')}</td><td className="px-2 py-2 text-right tabular-nums">{item.unitCost === null ? 'Kaydedilmedi' : formatMoney(item.unitCost)}</td><td className="px-2 py-2 text-right tabular-nums">{formatMoney(item.currentPurchasePrice)}</td></tr>)}</tbody></table></div> : <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground" data-testid="report-receipts-empty">Bu dönem için stok giriş kaydı yok.</p>}
      </ReportSection>
      <ReportSection title="Stok — güncel snapshot" icon={<PackagePlus className="size-4" />} testId="report-stock">
        <p className="mb-3 text-[10px] text-muted-foreground">Eldeki stok ve FIFO değeri güncel durumdur; dönem içi giriş/çıkış toplamı değildir.</p>
         <div className="grid grid-cols-2 gap-3"><div><p className="control-label">Eldeki miktar</p><p className="text-lg font-bold" data-testid="report-stock-on-hand">{report.stock.onHandQuantity.toLocaleString('tr-TR')}</p></div><div><p className="control-label">FIFO stok değeri</p><p className="text-lg font-bold text-[#237ca8]" data-testid="report-stock-estimated-value">{formatMoney(report.stock.estimatedValue)}</p><p className="mt-1 text-[10px] text-muted-foreground">Tahmini açılış katmanı: {formatMoney(report.stock.openingEstimatedValue)}</p></div></div>
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs sm:grid-cols-4">{[['Stok hareketi', report.stock.movementCount], ['Dönem girişi', report.stock.receiptQuantity], ['Dönem çıkışı', report.stock.issueQuantity], ['Transfer', report.stock.transferQuantity]].map(([label, value]) => <div key={label as string}><p className="text-[10px] text-muted-foreground">{label}</p><p className="mt-1 font-bold">{Number(value).toLocaleString('tr-TR')}</p></div>)}</div>
      </ReportSection>
    </div>
    <ReportSection title="Stoklu alımlar · bölüm ve maliyet merkezi" icon={<ArrowDownLeft className="size-4" />} testId="report-inventory-purchase-centers">
      <p className="mb-3 text-[10px] leading-5 text-muted-foreground">Stok kartlı satın alma mal kabullerinin satır bazında maliyet dağılımı. Bu tutar stok maliyetidir; faaliyet gideri toplamına eklenmez. Para birimleri ayrı gösterilir.</p>
      {report.purchasing.inventoryPurchaseByCenter.length ? <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead className="legacy-table-head"><tr><th className="px-2 py-2">Bölüm / sorumluluk merkezi</th><th className="px-2 py-2">Döviz</th><th className="px-2 py-2 text-right">Kalem / miktar</th><th className="px-2 py-2 text-right">Hasarlı</th><th className="px-2 py-2 text-right">Alış maliyeti</th></tr></thead>
          <tbody className="divide-y divide-border">{report.purchasing.inventoryPurchaseByCenter.map((group, index) => <tr key={`${group.departmentName}-${group.responsibilityCenterCode}-${group.currency}-${index}`} data-testid={`report-inventory-center-${index}`}>
            <td className="px-2 py-2"><span className="block font-semibold">{group.departmentName ?? "Bölüm atanmadı"}</span><span className="text-[10px] text-muted-foreground">{group.responsibilityCenterCode ? `${group.responsibilityCenterCode} · ` : ""}{group.responsibilityCenterName ?? "Merkez atanmadı"}</span></td>
            <td className="px-2 py-2">{group.currency}</td><td className="px-2 py-2 text-right tabular-nums">{group.lineCount} · {group.quantity.toLocaleString("tr-TR")}</td>
            <td className="px-2 py-2 text-right tabular-nums">{group.damagedQuantity.toLocaleString("tr-TR")}</td><td className="px-2 py-2 text-right font-bold tabular-nums">{group.recordedCost.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {group.currency}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground" data-testid="report-inventory-centers-empty">Bu dönem için stoklu satın alma mal kabulü yok.</p>}
      {report.purchasing.inventoryPurchaseLines.length > 0 && <div className="mt-4 overflow-x-auto border-t border-border pt-3">
        <p className="mb-2 text-xs font-bold">Son 100 stoklu alım kalemi</p>
        <table className="w-full min-w-[760px] text-left text-xs"><thead className="legacy-table-head"><tr><th className="px-2 py-2">Tarih / belge</th><th className="px-2 py-2">Stok kartı</th><th className="px-2 py-2">Bölüm · merkez</th><th className="px-2 py-2 text-right">Miktar</th><th className="px-2 py-2 text-right">Maliyet</th></tr></thead>
          <tbody className="divide-y divide-border">{report.purchasing.inventoryPurchaseLines.map((line, index) => <tr key={`${line.receiptNumber}-${line.stockCode}-${index}`} data-testid={`report-inventory-line-${index}`}>
            <td className="px-2 py-2"><span>{formatDate(line.receivedDate)}</span><span className="block mono text-[10px] text-muted-foreground">{line.receiptNumber} · {line.purchaseOrderNumber}</span></td>
            <td className="px-2 py-2"><span className="mono font-semibold">{line.stockCode}</span><span className="ml-1">{line.stockName}</span><span className="block text-[10px] text-muted-foreground">{line.supplierName}</span></td>
            <td className="px-2 py-2">{line.departmentName ?? "—"}<span className="block text-[10px] text-muted-foreground">{line.responsibilityCenterCode ?? ""} {line.responsibilityCenterName ?? ""}</span></td>
            <td className="px-2 py-2 text-right tabular-nums">{line.quantity.toLocaleString("tr-TR")} · hasarlı {line.damagedQuantity.toLocaleString("tr-TR")}</td>
            <td className="px-2 py-2 text-right font-semibold tabular-nums">{line.recordedCost.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {line.currency}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </ReportSection>
    <ReportSection title="Stok dışı alımlar · gider dağılımı" icon={<ArrowDownLeft className="size-4" />} testId="report-direct-expenses">
      <p className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-5 text-amber-950">Bu bölüm, mal kabulde kullanılabilir olarak alınan stok dışı sipariş satırlarının tutarını bölüm ve sorumluluk merkezine göre gösterir. Stok hareketi, tedarikçi borcu veya muhasebe fişi oluşturmaz. Para birimleri ayrı gösterilir; hasarlı miktar gider toplamına katılmaz.</p>
      <p className="mb-3 text-xs font-semibold">Dönemde {report.purchasing.directExpenseLineCount.toLocaleString("tr-TR")} gider satırı</p>
      {report.purchasing.directExpenseByCenter.length ? <div className="overflow-x-auto">
        <table className="w-full min-w-[650px] text-left text-xs">
          <thead className="legacy-table-head"><tr><th className="px-2 py-2">Bölüm / sorumluluk merkezi</th><th className="px-2 py-2">Döviz</th><th className="px-2 py-2 text-right">Kalem / miktar</th><th className="px-2 py-2 text-right">Net</th><th className="px-2 py-2 text-right">KDV</th><th className="px-2 py-2 text-right">Toplam</th></tr></thead>
          <tbody className="divide-y divide-border">{report.purchasing.directExpenseByCenter.map((group, index) => <tr key={`${group.departmentName}-${group.responsibilityCenterCode}-${group.currency}-${index}`} data-testid={`report-expense-center-${index}`}>
            <td className="px-2 py-2"><span className="block font-semibold">{group.departmentName ?? "Bölüm atanmadı"}</span><span className="text-[10px] text-muted-foreground">{group.responsibilityCenterCode ? `${group.responsibilityCenterCode} · ` : ""}{group.responsibilityCenterName ?? "Merkez atanmadı"}</span></td>
            <td className="px-2 py-2">{group.currency}</td><td className="px-2 py-2 text-right tabular-nums">{group.lineCount} kalem · {group.quantity.toLocaleString("tr-TR")}</td>
            <td className="px-2 py-2 text-right tabular-nums">{group.netAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {group.currency}</td>
            <td className="px-2 py-2 text-right tabular-nums">{group.vatAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {group.currency}</td>
            <td className="px-2 py-2 text-right font-bold tabular-nums">{group.grossAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {group.currency}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground" data-testid="report-direct-expenses-empty">Bu dönem için mal kabulü yapılmış stok dışı gider satırı yok.</p>}
      {report.purchasing.directExpenseLines.length > 0 && <div className="mt-4 overflow-x-auto border-t border-border pt-3">
        <p className="mb-2 text-xs font-bold">Son gider kalemleri</p>
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="legacy-table-head"><tr><th className="px-2 py-2">Tarih / belge</th><th className="px-2 py-2">Tedarikçi · gider</th><th className="px-2 py-2">Bölüm · merkez</th><th className="px-2 py-2 text-right">Kullanılabilir</th><th className="px-2 py-2 text-right">Hasarlı</th><th className="px-2 py-2 text-right">Net / toplam</th></tr></thead>
          <tbody className="divide-y divide-border">{report.purchasing.directExpenseLines.map((line, index) => <tr key={`${line.receiptNumber}-${line.purchaseOrderNumber}-${index}`} data-testid={`report-direct-expense-line-${index}`}>
            <td className="px-2 py-2"><span className="block">{formatDate(line.receivedDate)}</span><span className="mono text-[10px] text-muted-foreground">{line.receiptNumber} · {line.purchaseOrderNumber}</span></td>
            <td className="px-2 py-2"><span className="block font-semibold">{line.supplierName}</span><span className="text-[10px] text-muted-foreground">{line.description}</span></td>
            <td className="px-2 py-2"><span className="block">{line.departmentName ?? "—"}</span><span className="text-[10px] text-muted-foreground">{line.responsibilityCenterCode ?? ""} {line.responsibilityCenterName ?? ""}</span></td>
            <td className="px-2 py-2 text-right tabular-nums">{line.quantity.toLocaleString("tr-TR")} {line.unit}</td>
            <td className="px-2 py-2 text-right tabular-nums">{line.damagedQuantity.toLocaleString("tr-TR")} {line.unit}</td>
            <td className="px-2 py-2 text-right tabular-nums"><span className="block">{line.netAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {line.currency}</span><span className="text-[10px] font-semibold">{line.grossAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} {line.currency}</span></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </ReportSection>
    <div className="grid gap-3 xl:grid-cols-2">
      <ReportSection title="Sipariş özeti" icon={<BarChart3 className="size-4" />} testId="report-orders">
        <div className="mb-3 grid grid-cols-2 gap-3"><div><p className="control-label">Toplam sipariş</p><p className="text-lg font-bold" data-testid="report-orders-total">{report.orders.total.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Aktif</p><p className="text-lg font-bold text-sky-700" data-testid="report-orders-active">{report.orders.active.toLocaleString('tr-TR')}</p></div></div>
        <div className="space-y-2">{report.orders.statuses.length ? report.orders.statuses.map((item) => <div key={item.status} className="flex items-center justify-between border-t border-border py-2 text-xs" data-testid={`report-order-status-${item.status}`}><span>{statusLabels[item.status] ?? item.status}</span><span className="font-bold">{item.count.toLocaleString('tr-TR')}</span></div>) : <p className="text-xs text-muted-foreground" data-testid="report-orders-status-empty">Durum dağılımı bulunmuyor.</p>}</div>
      </ReportSection>
      <ReportSection title="Üretim özeti" icon={<Activity className="size-4" />} testId="report-production">
        <div className="grid grid-cols-2 gap-3"><div><p className="control-label">İş emri</p><p className="text-lg font-bold" data-testid="report-work-order-count">{report.production.workOrderCount.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Tamamlanan iş emri</p><p className="text-lg font-bold text-emerald-700" data-testid="report-completed-work-order-count">{report.production.completedWorkOrderCount.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Planlanan miktar</p><p className="text-sm font-bold" data-testid="report-planned-quantity">{report.production.plannedQuantity.toLocaleString('tr-TR')}</p></div><div><p className="control-label">Üretilen miktar</p><p className="text-sm font-bold text-sky-700" data-testid="report-produced-quantity">{report.production.producedQuantity.toLocaleString('tr-TR')}</p></div></div>
      </ReportSection>
    </div>
    <div className="rounded-md border border-[#d8e5ea] bg-[#f4f8fa] px-3 py-3 text-[11px] leading-5 text-[#526a7c]" data-testid="report-data-limitations"><span className="font-bold text-[#18324c]">Rapor kapsamı:</span> Resmî bilanço/varlıklar, krediler ve taksitler, faaliyet giderleri ve bütçeler için gerekli kayıtlar uygulamada henüz tutulmuyor; bu raporlar mevcut verilerle üretilemez.</div>
  </div>;
}

export function ReportsPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState<{ from?: string; to?: string }>({});
  const params = useMemo(() => ({ from: applied.from, to: applied.to }), [applied.from, applied.to]);
  const reports = useGetReports(params);
  const apply = () => {
    if (from && to && from > to) return;
    setApplied({ from: from || undefined, to: to || undefined });
  };
  return <div className="animate-rise">
     <PageHeading eyebrow="Yönetim görünümü" title="Raporlar" description="Satış, cari, satın alma, stok ve üretim kayıtlarından oluşan yönetim raporları" />
     <Banner kicker="Operasyon raporları" title="Kararı aynı dönem üzerinden verin." description="Satış ve hareket toplamları seçilen tarih aralığını; cari bakiyeler ile eldeki stok bugünkü durumu gösterir." />
    <Card className="mb-3 border-border shadow-none"><CardContent className="flex flex-col gap-3 p-3 md:flex-row md:items-end"><div><label className="control-label" htmlFor="report-from">Başlangıç</label><div className="relative"><CalendarDays className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><Input id="report-from" className="legacy-input pl-8" type="date" value={from} onChange={(event) => setFrom(event.target.value)} data-testid="input-report-from" /></div></div><div><label className="control-label" htmlFor="report-to">Bitiş</label><div className="relative"><CalendarDays className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><Input id="report-to" className="legacy-input pl-8" type="date" value={to} onChange={(event) => setTo(event.target.value)} data-testid="input-report-to" /></div></div><PrimaryButton onClick={apply} disabled={Boolean(from && to && from > to)} data-testid="button-apply-report-filter"><RefreshCw className="size-3.5" /> Raporu getir</PrimaryButton><p className="text-[10px] text-muted-foreground md:ml-auto" data-testid="text-report-period">{applied.from || applied.to ? `${applied.from ?? 'Başlangıç yok'} — ${applied.to ?? 'Bitiş yok'}` : 'Tüm dönem'}</p></CardContent></Card>
    {from && to && from > to ? <p className="mb-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800" role="alert" data-testid="text-report-date-error">Başlangıç tarihi bitiş tarihinden sonra olamaz.</p> : null}
    {reports.isLoading ? <LoadingBlock rows={6} /> : reports.isError ? <ErrorBlock onRetry={() => void reports.refetch()} /> : reports.data ? <><div className="mb-2 flex items-center justify-between text-[10px] text-muted-foreground"><span data-testid="text-report-generated-at">Oluşturulma: {formatDate(reports.data.generatedAt, true)}</span><span>{reports.data.from || reports.data.to ? 'Seçilen dönem' : 'Tüm dönem'}</span></div><ReportsContent report={reports.data} /></> : <EmptyState title="Rapor verisi yok" detail="Seçilen dönem için API rapor verisi bulunmuyor." />}
  </div>;
}