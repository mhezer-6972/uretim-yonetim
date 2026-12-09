import { useState } from 'react';
import { MailIntegrationSettingsPanel } from './mail-settings-panels';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Database,
  Link2,
  ListFilter,
  LockKeyhole,
  Mail,
  RefreshCw,
  Server,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';

type IntegrationView = 'overview' | 'mail' | 'luca';

const lucaSchema = z.object({
  userId: z.string().trim().min(1, 'Kullanıcı adı gereklidir.'),
  password: z.string(),
  apiBaseUrl: z.string().trim().url('Geçerli bir API taban adresi girin.'),
  firmId: z.string(),
  autoEmail: z.enum(['off', 'on']),
});

type LucaValues = z.infer<typeof lucaSchema>;

const lucaDefaults: LucaValues = {
  userId: '',
  password: '',
  apiBaseUrl: '',
  firmId: '',
  autoEmail: 'off',
};

const lucaMappingCategories = [
  { id: 'unit', title: 'Birim eşleme', label: 'Birim' },
  { id: 'work', title: 'İş / iş emri eşleme', label: 'İş / iş emri' },
  { id: 'district', title: 'İlçe eşleme', label: 'İlçe' },
  { id: 'tax-office', title: 'Vergi dairesi eşleme', label: 'Vergi dairesi' },
] as const;

function StatusPill({ children, tone = 'neutral' }: { children: string; tone?: 'neutral' | 'warning' | 'success' }) {
  const toneClass = tone === 'warning'
    ? 'border-amber-200 bg-amber-50 text-amber-800'
    : tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-slate-200 bg-slate-50 text-slate-600';

  return <Badge variant="outline" className={`gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${toneClass}`} data-testid="status-integration">
    <span className={`size-1.5 rounded-full ${tone === 'success' ? 'bg-emerald-500' : tone === 'warning' ? 'bg-amber-500' : 'bg-slate-400'}`} />
    {children}
  </Badge>;
}

function DraftNotice({ provider }: { provider: 'Mail' | 'Luca' }) {
  return <div className="flex gap-3 rounded-md border border-sky-200 bg-sky-50/70 p-3.5 text-[11px] leading-5 text-sky-950" data-testid={`notice-${provider.toLowerCase()}-not-connected`}>
    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sky-700" />
    <div>
      <p className="font-semibold">Bu ekran yalnızca taslak doğrulaması yapar.</p>
      <p className="text-sky-900/75">{provider} için canlı bağlantı kurulmaz ve ayarlar sunucuya kaydedilmez. Formu gönderdiğinizde yalnızca bu ekranda bir doğrulama mesajı gösterilir.</p>
    </div>
  </div>;
}

function DetailHeader({ provider, onBack }: { provider: 'Mail' | 'Luca'; onBack: () => void }) {
  const isMail = provider === 'Mail';
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
    <div className="flex items-start gap-3">
      <Button type="button" variant="outline" size="icon" className="mt-0.5 size-8 rounded-md bg-card" onClick={onBack} data-testid={`button-back-${provider.toLowerCase()}`} aria-label="Entegrasyonlara dön">
        <ArrowLeft className="size-4" />
      </Button>
      <div>
        <p className="eyebrow">{isMail ? 'Mail entegrasyonu' : 'Luca entegrasyonu'}</p>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">{isMail ? 'Sipariş gelen kutusu' : 'e-Fatura ve e-İrsaliye taslağı'}</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          {isMail ? 'Gelen e-postalardan sipariş akışına geçiş için alanları düzenleyin.' : 'Luca ile veri akışında kullanılacak bağlantı alanlarını gözden geçirin.'}
        </p>
      </div>
    </div>
    <StatusPill tone="warning">Bağlantı kurulmadı</StatusPill>
  </div>;
}

function MailSettings({ onBack }: { onBack: () => void }) {
  return <div className="animate-rise"><MailIntegrationSettingsPanel onBack={onBack} /></div>;
}

function LucaMappingPanel({ id, title, label }: { id: string; title: string; label: string }) {
  return <Card className="overflow-hidden border-slate-200 shadow-[0_2px_8px_hsl(215_39%_20%_/_0.04)]" data-testid={`panel-luca-mapping-${id}`}>
    <CardHeader className="border-b border-border px-4 py-3 sm:px-5">
      <CardTitle className="text-xs font-bold">{title}</CardTitle>
    </CardHeader>
    <CardContent className="p-0">
      <div className="grid grid-cols-[1fr_180px] border-b border-border bg-slate-50/80 px-4 py-2 text-[9px] font-bold uppercase tracking-[.1em] text-slate-400 sm:grid-cols-[1fr_240px] sm:px-5" role="row">
        <span data-testid={`text-luca-${id}-system-header`}>Sistemdeki bilgi</span>
        <span data-testid={`text-luca-${id}-code-header`}>Luca kodu</span>
      </div>
      <div className="grid grid-cols-[1fr_180px] items-center gap-3 px-4 py-3.5 text-[11px] text-muted-foreground sm:grid-cols-[1fr_240px] sm:px-5">
        <span data-testid={`text-luca-${id}-empty`}>{label} değeri bekleniyor.</span>
        <select className="h-8 w-full rounded-md border border-input bg-muted/50 px-2 text-[11px] text-muted-foreground outline-none" disabled value="" onChange={() => undefined} data-testid={`select-luca-${id}-code`}>
          <option value="">Luca kodu bekleniyor</option>
        </select>
      </div>
      <p className="border-t border-dashed border-border px-4 py-2.5 text-[10px] text-muted-foreground sm:px-5">Harici parametre listesi gelmeden eşleme seçilemez.</p>
    </CardContent>
  </Card>;
}

function LucaDefinitions() {
  const [definitionRefreshState] = useState<'blocked'>('blocked');

  return <div className="space-y-3">
    <Card className="border-amber-200 bg-amber-50/50 shadow-[0_2px_8px_hsl(215_39%_20%_/_0.04)]">
      <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex items-start gap-3">
          <div className="grid size-8 shrink-0 place-items-center rounded-md bg-white text-amber-700 shadow-sm"><RefreshCw className="size-4" /></div>
          <div>
            <p className="text-xs font-bold text-[#18324c]">Luca parametre listeleri</p>
            <p className="mt-1 text-[10px] leading-4 text-amber-900/75" data-testid="status-luca-parameter-refresh">
              {definitionRefreshState === 'blocked' ? 'Yenileme kullanılamıyor · canlı Luca bağlantısı yok.' : 'Parametre listesi hazır.'}
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" disabled className="h-8 shrink-0 text-[11px]" data-testid="button-refresh-luca-parameters">
          <RefreshCw className="size-3.5" />Parametreleri yenile
        </Button>
      </CardContent>
    </Card>
    <div className="grid gap-3">
      {lucaMappingCategories.map((category) => <LucaMappingPanel key={category.id} {...category} />)}
    </div>
    <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10px] leading-4 text-muted-foreground" data-testid="status-luca-mapping-disabled">
      <LockKeyhole className="mt-0.5 size-3.5 shrink-0" />
      Eşleme seçenekleri, yalnızca harici Luca parametre listesi alındığında etkinleşir. Bu taslak ekranda örnek kod veya operasyon değeri gösterilmez.
    </div>
  </div>;
}

function LucaBulkSend() {
  const [documentType, setDocumentType] = useState<'invoices' | 'dispatches'>('invoices');

  return <div className="space-y-3">
    <div className="flex w-fit gap-1 rounded-md border border-border bg-slate-100/80 p-1" role="tablist" aria-label="Belge türü">
      <button type="button" role="tab" aria-selected={documentType === 'invoices'} className={`h-8 rounded px-3 text-[11px] font-semibold transition-colors ${documentType === 'invoices' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted'}`} onClick={() => setDocumentType('invoices')} data-testid="tab-luca-bulk-invoices">Faturalar</button>
      <button type="button" role="tab" aria-selected={documentType === 'dispatches'} className={`h-8 rounded px-3 text-[11px] font-semibold transition-colors ${documentType === 'dispatches' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted'}`} onClick={() => setDocumentType('dispatches')} data-testid="tab-luca-bulk-dispatches">İrsaliyeler</button>
    </div>
    <Card className="border-slate-200 shadow-[0_2px_8px_hsl(215_39%_20%_/_0.05)]">
      <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_1fr_1.2fr_auto] md:items-end">
        <label>
          <span className="control-label">Başlangıç</span>
          <Input type="date" data-testid="input-luca-bulk-start-date" />
        </label>
        <label>
          <span className="control-label">Bitiş</span>
          <Input type="date" data-testid="input-luca-bulk-end-date" />
        </label>
        <label>
          <span className="control-label">Durum</span>
          <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm outline-none focus:ring-1 focus:ring-ring" defaultValue="all" data-testid="select-luca-bulk-status">
            <option value="all">Tüm durumlar</option>
            <option value="pending">Gönderilmeyi bekleyenler</option>
            <option value="sent">Gönderilenler</option>
          </select>
        </label>
        <Button type="button" disabled className="h-9 text-xs" data-testid="button-luca-bulk-list">
          <ListFilter className="size-3.5" />Listele
        </Button>
      </CardContent>
      <div className="border-t border-border bg-slate-50/70 px-4 py-2.5 text-[10px] text-muted-foreground" data-testid="status-luca-bulk-list-disabled">
        {documentType === 'invoices' ? 'Faturalar' : 'İrsaliyeler'} için listeleme, canlı Luca bağlantısı olmadığı için devre dışıdır.
      </div>
    </Card>
    <Card className="overflow-hidden border-slate-200 shadow-[0_2px_8px_hsl(215_39%_20%_/_0.05)]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left">
          <thead className="bg-slate-100/80 text-[9px] font-bold uppercase tracking-[.1em] text-slate-500">
            <tr>
              <th className="px-4 py-2.5 font-bold" data-testid="header-luca-bulk-document">Belge no</th>
              <th className="px-4 py-2.5 font-bold" data-testid="header-luca-bulk-date">Tarih</th>
              <th className="px-4 py-2.5 font-bold" data-testid="header-luca-bulk-customer">Cari</th>
              <th className="px-4 py-2.5 text-right font-bold" data-testid="header-luca-bulk-net">Net</th>
              <th className="px-4 py-2.5 font-bold" data-testid="header-luca-bulk-luca">Luca</th>
              <th className="px-4 py-2.5 font-bold" data-testid="header-luca-bulk-result">Sonuç</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={6} className="px-4 py-12 text-center">
                <div className="mx-auto grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-400"><Database className="size-4" /></div>
                <p className="mt-3 text-xs font-semibold text-[#18324c]" data-testid="status-luca-bulk-empty">Gösterilecek belge yok</p>
                <p className="mx-auto mt-1 max-w-md text-[10px] leading-4 text-muted-foreground">Liste, canlı Luca bağlantısı kurulmadığı için boş tutuluyor. Herhangi bir belge listelenmedi veya gönderilmedi.</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
    <div className="flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2.5 text-[10px] leading-4 text-sky-900" data-testid="status-luca-bulk-no-connection">
      <ShieldCheck className="size-3.5 shrink-0 text-sky-700" />Listeleme ve Luca'ya gönderim işlemleri bu UI-only taslakta yapılmaz.
    </div>
  </div>;
}

function LucaSettings({ onBack }: { onBack: () => void }) {
  const [feedback, setFeedback] = useState('');
  const form = useForm<LucaValues>({
    resolver: zodResolver(lucaSchema),
    defaultValues: lucaDefaults,
    mode: 'onTouched',
  });

  const submit = (values: LucaValues) => {
    setFeedback(`Taslak doğrulandı: ${values.apiBaseUrl}. Luca bağlantısı kurulmadı ve ayarlar sunucuya kaydedilmedi.`);
  };

  return <div className="animate-rise">
    <DetailHeader provider="Luca" onBack={onBack} />
    <DraftNotice provider="Luca" />
    <Form {...form}>
      <form onSubmit={form.handleSubmit(submit)} className="mt-4" noValidate>
        <Tabs defaultValue="connection" className="w-full">
          <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-md border border-border bg-slate-100/80 p-1 sm:w-fit" data-testid="tabs-luca-settings">
            <TabsTrigger value="connection" className="h-8 text-[11px]" data-testid="tab-luca-connection">Bağlantı</TabsTrigger>
            <TabsTrigger value="definitions" className="h-8 text-[11px]" data-testid="tab-luca-definitions">Tanımlamalar</TabsTrigger>
            <TabsTrigger value="bulk-send" className="h-8 text-[11px]" data-testid="tab-luca-bulk-send">Toplu Gönderim</TabsTrigger>
          </TabsList>

          <TabsContent value="connection" className="mt-3">
            <Card className="overflow-hidden border-slate-200 shadow-[0_2px_8px_hsl(215_39%_20%_/_0.05)]">
              <CardHeader className="border-b border-border px-4 py-3.5 sm:px-5">
                <CardTitle className="text-sm">Bağlantı bilgileri</CardTitle>
                <CardDescription className="mt-1 text-[11px]">Luca bağlantı taslağı için gerekli alanları doldurun. Firma listesi dış sistemden gelmediği için burada seçenek gösterilmez.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
                <FormField control={form.control} name="userId" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="control-label">Kullanıcı adı</FormLabel>
                    <FormControl><Input placeholder="Luca kullanıcı adınız" autoComplete="off" {...field} data-testid="input-luca-user-id" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="password" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="control-label">Şifre</FormLabel>
                    <FormControl><Input type="password" disabled placeholder="Canlı bağlantı etkin değil" {...field} value="" data-testid="input-luca-password" /></FormControl>
                    <FormDescription className="flex items-center gap-1 text-[10px]"><LockKeyhole className="size-3" />Şifre alanı güvenlik nedeniyle devre dışıdır; hiçbir parola tutulmaz.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="apiBaseUrl" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="control-label">API taban adresi</FormLabel>
                    <FormControl><Input type="url" placeholder="https://luca.ornekfirma.com" autoComplete="off" {...field} data-testid="input-luca-api-base-url" /></FormControl>
                    <FormDescription className="text-[10px]">Yalnızca biçim doğrulaması yapılır; bu adrese istek gönderilmez.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="firmId" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="control-label">Firma</FormLabel>
                    <FormControl>
                      <select className="flex h-9 w-full rounded-md border border-input bg-muted/40 px-3 text-sm text-muted-foreground shadow-sm outline-none" disabled value="" onChange={field.onChange} data-testid="select-luca-firm">
                        <option value="">Önce bağlantı kurulmalı</option>
                      </select>
                    </FormControl>
                    <FormDescription className="text-[10px]">Harici veri alınmadığı için firma listesi boş ve devre dışıdır.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="autoEmail" render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel className="control-label">Otomatik e-posta</FormLabel>
                    <FormControl>
                      <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm outline-none focus:ring-1 focus:ring-ring sm:max-w-[260px]" {...field} data-testid="select-luca-auto-email">
                        <option value="off">Kapalı</option>
                        <option value="on">Açık</option>
                      </select>
                    </FormControl>
                    <FormDescription className="text-[10px]">Fatura akışı için otomatik e-posta taslağı; canlı gönderim yoktur.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
              <div className="flex flex-wrap gap-2 border-t border-border bg-slate-50/70 px-4 py-3 sm:px-5">
                <Button type="button" variant="outline" className="h-8 text-[11px]" disabled data-testid="button-luca-connect-firm"><Link2 className="size-3.5" />Bağlan / firmaları getir</Button>
                <span className="flex items-center text-[10px] text-muted-foreground">Canlı bağlantı kurulmadığı için devre dışıdır.</span>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value="definitions" className="mt-3">
            <LucaDefinitions />
          </TabsContent>

          <TabsContent value="bulk-send" className="mt-3">
            <LucaBulkSend />
          </TabsContent>
        </Tabs>

        {feedback ? <div role="status" className="mt-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[11px] leading-5 text-emerald-900" data-testid="status-luca-draft-saved"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" /><span>{feedback}</span></div> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="submit" className="h-9 text-xs" data-testid="button-validate-luca-draft"><CheckCircle2 className="size-3.5" />Ayarları doğrula</Button>
          <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => form.reset(lucaDefaults)} data-testid="button-reset-luca-form">Formu temizle</Button>
          <span className="ml-1 text-[10px] text-muted-foreground">Gizli bilgiler varsayılan olarak boş bırakılır.</span>
        </div>
      </form>
    </Form>
  </div>;
}

function IntegrationCard({
  provider,
  description,
  category,
  icon,
  onOpen,
}: {
  provider: 'Mail' | 'Luca';
  description: string;
  category: string;
  icon: 'mail' | 'luca';
  onOpen: () => void;
}) {
  return <button type="button" className="group flex min-h-44 w-full flex-col justify-between rounded-lg border border-border bg-card p-4 text-left shadow-[0_2px_8px_hsl(215_39%_20%_/_0.05)] transition-transform hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-[0_8px_18px_hsl(215_39%_20%_/_0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onOpen} data-testid={`button-open-${provider.toLowerCase()}-integration`}>
    <div className="flex items-start justify-between gap-3">
      <span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">{provider === 'Mail' ? '01' : '02'}</span>
      <StatusPill tone="warning">Taslak</StatusPill>
    </div>
    <div>
      <div className={`mb-3 grid size-11 place-items-center rounded-xl border shadow-sm ${icon === 'mail' ? 'border-sky-200 bg-sky-50 text-sky-600' : 'border-cyan-200 bg-cyan-50 text-cyan-700'}`}>
        {icon === 'mail' ? <Mail className="size-6" /> : <span className="text-sm font-black tracking-tight">luca</span>}
      </div>
      <h3 className="text-base font-bold text-[#18324c]">{provider}</h3>
      <p className="mt-1 max-w-sm text-[11px] leading-5 text-muted-foreground">{description}</p>
    </div>
    <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
      <span className="text-[9px] font-bold uppercase tracking-[.14em] text-muted-foreground">{category}</span>
      <span className="grid size-6 place-items-center rounded-full bg-slate-100 text-slate-500 transition-colors group-hover:bg-sky-100 group-hover:text-sky-700"><ArrowRight className="size-3.5" /></span>
    </div>
  </button>;
}

function IntegrationOverview({ onOpen }: { onOpen: (view: Exclude<IntegrationView, 'overview'>) => void }) {
  return <div className="animate-rise">
    <div className="relative overflow-hidden rounded-xl bg-[linear-gradient(105deg,hsl(215_45%_18%),hsl(196_63%_44%))] px-5 py-5 text-white shadow-[0_8px_20px_hsl(215_45%_18%_/_0.16)] sm:px-6 sm:py-6">
      <div className="absolute -right-10 -top-20 size-48 rounded-full border border-white/10" />
      <div className="absolute right-20 top-8 size-2 rounded-full bg-sky-200/80" />
      <div className="relative max-w-xl">
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-sky-200">Bağlantı merkezi</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">İş akışınız<br /><span className="text-sky-200">tek merkezde.</span></h2>
        <p className="mt-2 text-[11px] leading-5 text-slate-200">Gmail sipariş gelen kutusunu ve Luca bağlantı taslağını aynı merkezden yönetin. Gmail okuma ve iş emri otomasyonu açıkça etkinleştirilene kadar kapalıdır.</p>
      </div>
    </div>
    <div className="mt-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600"><span className="size-1.5 rounded-full bg-emerald-500" />2 entegrasyon noktası</div>
      <span className="hidden text-[10px] text-muted-foreground sm:inline">Gmail gelen kutusu varsayılan olarak kapalıdır.</span>
    </div>
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <IntegrationCard provider="Mail" description="Gmail üzerinden yeni siparişleri içe aktarın ve Otopilot'a bağlayın." category="Gmail & sipariş" icon="mail" onOpen={() => onOpen('mail')} />
      <IntegrationCard provider="Luca" description="Muhasebe ve finans süreci için bağlantı taslağı." category="Muhasebe & finans" icon="luca" onOpen={() => onOpen('luca')} />
    </div>
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <div className="rounded-md border border-border bg-card p-3" data-testid="text-integration-local-only"><CircleAlert className="size-4 text-amber-600" /><p className="mt-2 text-xs font-semibold text-[#18324c]">Sınırlı e-posta kapsamı</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Yalnızca belirlediğiniz gönderenden gelen yeni sipariş iletileri kontrol edilir.</p></div>
      <div className="rounded-md border border-border bg-card p-3" data-testid="text-integration-no-connection"><LockKeyhole className="size-4 text-slate-500" /><p className="mt-2 text-xs font-semibold text-[#18324c]">İşlem kontrolü</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">E-postalar silinmez ve okundu olarak işaretlenmez; Otopilot ayrıca açılır.</p></div>
      <div className="rounded-md border border-border bg-card p-3" data-testid="text-integration-no-secrets"><ShieldCheck className="size-4 text-sky-600" /><p className="mt-2 text-xs font-semibold text-[#18324c]">Gizli bilgi tutulmaz</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Parola ve token alanları varsayılan olarak boş kalır.</p></div>
    </div>
  </div>;
}

export function IntegrationsSettings() {
  const [view, setView] = useState<IntegrationView>('overview');

  return <section className="min-h-[calc(100dvh-170px)] w-full max-w-5xl">
    {view === 'overview' ? <IntegrationOverview onOpen={setView} /> : view === 'mail' ? <MailSettings onBack={() => setView('overview')} /> : <LucaSettings onBack={() => setView('overview')} />}
  </section>;
}

export default IntegrationsSettings;