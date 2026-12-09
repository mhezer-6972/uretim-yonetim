import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AuthenticateWithRedirectCallback, ClerkProvider, SignUp as ClerkSignUp, useAuth, useClerk, useUser } from '@clerk/react';
import { useSignUp } from '@clerk/react/legacy';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, CircleDot, Factory, Gauge, Layers3, Network } from 'lucide-react';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { DatabaseEnvironmentRecovery } from '@/components/database-environment-recovery';
import { bindDatabaseEnvironmentToUser, clearDatabaseEnvironment, gmailOAuthReturnDatabaseEnvironment } from '@/lib/database-environment';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { Brand } from '@/components/brand';
import { NativeAuthCard, nativeAuthAppearance } from '@/components/native-auth-card';
import { AppShell } from '@/components/app-shell';
import { ThemeProvider } from '@/components/theme-provider';
import { SupportContactEdgeMenu } from '@/components/support-contact-edge-menu';
import { supportWhatsappUrl } from '@/components/support-contact-config';
import { getGetMailAuthorizationAlertQueryKey, getGetMailIntegrationConnectionQueryKey, getGetOrganizationContextQueryKey, useAcceptEmployeeEmailInvitation } from '@workspace/api-client-react';
import { buildClerkSignUpMetadataFallbackParams, buildClerkSignUpParams, isUnsupportedClerkNameParameterError } from '@/lib/clerk-user';
import { getEmployeeInvitationErrorMessage } from '@/lib/employee-invitation-error';
import { isMembershipInvitationRequiredError } from '@/lib/membership-invitation-required';
import { getCachedCompanyDisplayName } from '@/lib/company-branding-logo-cache';
import { canEmployeeAccessMenu, employeeHomePath, type EmployeeMenuKey } from '@/lib/employee-menu-permissions';

const SignInPage = lazy(() => import('@/pages/sign-in-page'));
const NotFound = lazy(() => import('@/pages/not-found'));
const RecipesPage = lazy(() => import('@/pages/recipes-page'));
const OperationsPage = lazy(() => import('@/pages/operations-page'));
const StockPage = lazy(() => import('@/pages/stock-page'));
const QualityPage = lazy(() => import('@/pages/quality-page'));
const QualityDashboardPage = lazy(() => import('@/pages/quality-dashboard-page'));
const GoodsReceivingPage = lazy(() => import('@/pages/goods-receiving-page'));
const ShipmentsPage = lazy(() => import('@/pages/shipments-page'));
const OrganizationPage = lazy(() => import('@/pages/organization-page'));
const MembershipInvitationPage = lazy(() => import('@/pages/membership-invitation-page'));
const MrpPlanningPage = lazy(() => import('@/pages/mrp-page').then((module) => ({ default: module.MrpPlanningPage })));
const MrpRecipesPage = lazy(() => import('@/pages/mrp-recipes-page').then((module) => ({ default: module.MrpRecipesPage })));
const ProductionDefinitionsPage = lazy(() => import('@/pages/definitions-page').then((module) => ({ default: module.ProductionDefinitionsPage })));
const AccountsPage = lazy(() => import('@/pages/financial-pages').then((module) => ({ default: module.AccountsPage })));
const InvoicesPage = lazy(() => import('@/pages/financial-pages').then((module) => ({ default: module.InvoicesPage })));
const ReportsPage = lazy(() => import('@/pages/financial-pages').then((module) => ({ default: module.ReportsPage })));
const DashboardPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.DashboardPage })));
const ComingSoonPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.ComingSoonPage })));
const OrderDetailPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.OrderDetailPage })));
const OrdersPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.OrdersPage })));
const SettingsPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.SettingsPage })));
const WorkOrderDetailPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.WorkOrderDetailPage })));
const WorkOrdersPage = lazy(() => import('@/pages/app-pages').then((module) => ({ default: module.WorkOrdersPage })));

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
if (!clerkPubKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
function stripBase(path: string) { return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path; }
function navigateClerk(path: string, replace = false) {
  const next = stripBase(path);
  window.history[replace ? 'replaceState' : 'pushState']({}, '', `${basePath}${next === '/' ? '/' : next}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

const appearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: { logoPlacement: 'inside' as const, logoLinkUrl: basePath || '/', logoImageUrl: `${window.location.origin}${basePath}/logo.svg` },
  variables: { colorPrimary: '#087EAF', colorForeground: '#172A42', colorMutedForeground: '#61728A', colorDanger: '#B8322A', colorBackground: '#FFFFFF', colorInput: '#F5F8FB', colorInputForeground: '#172A42', colorNeutral: '#D8E2EC', fontFamily: 'DM Sans', borderRadius: '0.7rem' },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-white rounded-2xl w-[440px] max-w-full overflow-hidden shadow-xl',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'font-semibold text-[#10233D]',
    headerSubtitle: 'text-slate-500',
    socialButtonsBlockButtonText: 'text-[#10233D] font-semibold',
    formFieldLabel: 'text-[#10233D] font-semibold',
    footerActionLink: 'text-[#087EAF] font-semibold',
    footerActionText: 'text-slate-500',
    dividerText: 'text-slate-400',
    identityPreviewEditButton: 'text-[#087EAF]',
    formFieldSuccessText: 'text-emerald-700',
    alertText: 'text-red-700',
    logoBox: 'mb-4',
    logoImage: 'max-h-10',
    socialButtonsBlockButton: 'border-slate-200 bg-white hover:bg-slate-50',
    formButtonPrimary: 'bg-[#087EAF] hover:bg-[#076C95] text-white',
    formFieldInput: 'border-slate-200 bg-[#F5F8FB] text-[#172A42]',
    footerAction: 'bg-transparent',
    dividerLine: 'bg-slate-200',
    alert: 'border-red-200 bg-red-50',
    otpCodeFieldInput: 'border-slate-200',
    formFieldRow: 'mb-4',
    main: 'px-2',
  },
};

function LandingPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const [companyDisplayName] = useState(getCachedCompanyDisplayName);
  const platformLabel = companyDisplayName ? `${companyDisplayName} Üretim platformu` : 'Üretim platformu';
  return <div className="min-h-[100dvh] overflow-hidden bg-[#F4F7FA] text-[#10233D]">
    <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-6 md:px-10">
      <Brand />
      <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex" aria-label="Ana gezinme">
        <a href="#yaklasim" data-testid="link-landing-approach">Yaklaşım</a>
        <a href="#akış" data-testid="link-landing-flow">Akış</a>
        <a href="#hakkinda" data-testid="link-landing-about">Hakkında</a>
        <a href="/project-control-center/" data-testid="link-landing-project-control">Kontrol Merkezi</a>
      </nav>
      <div className="flex items-center gap-3">
        <a href="/project-control-center/" className="hidden min-h-10 items-center text-xs font-semibold text-slate-600 hover:text-primary sm:inline-flex md:hidden" data-testid="link-landing-project-control-mobile">Kontrol Merkezi</a>
        {isLoaded && isSignedIn ? <>
          <Link href="/dashboard" className="hidden text-sm font-semibold text-slate-600 hover:text-primary sm:inline" data-testid="link-landing-dashboard">Panele git</Link>
        </> : <>
          <Link href="/sign-in" className="hidden text-sm font-semibold text-slate-600 hover:text-primary sm:inline" data-testid="link-sign-in">Giriş yap</Link>
          <Link href="/sign-up" className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#10233D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#17365A]" data-testid="link-sign-up">Başlayın <ArrowRight className="size-4" /></Link>
        </>}
      </div>
    </header>
    <main>
      <section className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-10 md:grid-cols-[1.05fr_.95fr] md:px-10 md:pb-28 md:pt-20"><div className="absolute -left-40 top-24 size-[480px] rounded-full bg-sky-200/30 blur-3xl" /><div className="relative z-10 animate-rise"><div className="mb-6 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800"><CircleDot className="size-3.5" /> {platformLabel}</div><h1 className="max-w-3xl font-serif text-5xl font-semibold leading-[1.02] tracking-[-.045em] text-[#10233D] md:text-7xl">Üretiminiz için<br /><span className="text-[#087EAF]">tek kontrol noktası.</span></h1><p className="mt-7 max-w-xl text-lg leading-8 text-slate-600">Siparişler, üretim planı ve iş emirleri aynı ekranda. Üretim süreçlerini yalın ve takip edilebilir hale getirin.</p><div className="mt-9 flex flex-wrap gap-3"><Link href="/sign-up" className="inline-flex min-h-12 items-center gap-2 rounded-md bg-[#087EAF] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-900/10 hover:bg-[#076C95]" data-testid="link-hero-start">Operasyonunuzu kurun <ArrowRight className="size-4" /></Link><Link href="/sign-in" className="inline-flex min-h-12 items-center gap-2 rounded-md border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#10233D] hover:bg-slate-50" data-testid="link-hero-sign-in">Panele giriş yap</Link></div><div className="mt-10 flex items-center gap-5 text-xs text-slate-500"><span className="flex items-center gap-2"><Check className="size-4 text-emerald-600" /> Sipariş ve iş emri takibi</span><span className="flex items-center gap-2"><Check className="size-4 text-emerald-600" /> Türkçe arayüz</span></div></div><div className="relative"><div className="absolute -right-12 -top-10 size-48 rounded-full border border-sky-200/70" /><div className="absolute -bottom-12 -left-10 size-32 rounded-full border border-amber-200/70" /><div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-[#10233D] p-4 shadow-2xl shadow-[#10233D]/20 md:p-5"><div className="flex items-center justify-between border-b border-white/10 pb-4"><div className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-md bg-sky-400 text-xs font-bold text-[#10233D]">E</span><span className="text-xs font-semibold tracking-widest text-slate-200">ÖRNEK EKRAN</span></div><span className="flex items-center gap-1.5 text-[10px] text-slate-300"><i className="size-1.5 rounded-full bg-slate-400" /> arayüz örneği</span></div><div className="grid grid-cols-2 gap-3 py-5"><div className="rounded-lg border border-white/10 bg-white/5 p-3"><p className="text-[10px] text-slate-400">Aktif sipariş</p><p className="mt-2 font-serif text-3xl font-semibold text-white">24</p><p className="mt-1 text-[10px] text-sky-300">+6 bu hafta</p></div><div className="rounded-lg border border-white/10 bg-white/5 p-3"><p className="text-[10px] text-slate-400">Açık iş emri</p><p className="mt-2 font-serif text-3xl font-semibold text-white">18</p><p className="mt-1 text-[10px] text-amber-300">3 aksiyon bekliyor</p></div></div><div className="rounded-lg border border-white/10 bg-white/[.04] p-4"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-200">Haftalık üretim</p><span className="text-[10px] text-slate-500">Plan / gerçekleşen</span></div><div className="mt-5 flex h-28 items-end gap-3">{[42, 56, 48, 76, 64, 88, 71].map((h, index) => <div className="flex h-full flex-1 items-end gap-1" key={index}><i className="block w-1/2 rounded-t bg-white/15" style={{ height: `${h * .85}%` }} /><i className="block w-1/2 rounded-t bg-sky-400" style={{ height: `${h}%` }} /></div>)}</div><div className="mt-3 flex justify-between text-[9px] text-slate-500"><span>Pzt</span><span>Sal</span><span>Çar</span><span>Per</span><span>Cum</span><span>Cmt</span><span>Paz</span></div></div><div className="mt-3 rounded-lg bg-sky-400 p-3 text-[#10233D]"><div className="flex items-center gap-2"><Gauge className="size-4" /><span className="text-xs font-bold">Bugünün odağı</span></div><p className="mt-1 text-[11px] font-medium">3 termin bugün. Planı şimdi gözden geçirin.</p></div></div></div></section>
      <section id="yaklasim" className="border-y border-slate-200 bg-white"><div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:grid-cols-[.8fr_1.2fr] md:px-10 md:py-28"><div><p className="eyebrow">Üretim yönetimi</p><h2 className="mt-3 max-w-md font-serif text-4xl font-semibold leading-tight text-[#10233D]">Karmaşık üretim için sade bir çalışma alanı.</h2></div><div className="grid gap-8 sm:grid-cols-2"><div><Network className="size-6 text-sky-600" /><h3 className="mt-4 font-serif text-xl font-semibold">Dağınık bilgiyi birleştirir</h3><p className="mt-2 text-sm leading-6 text-slate-600">Sipariş durumu, termin, öncelik ve üretim karşılığı aynı kaydın etrafında tutulur.</p></div><div><Layers3 className="size-6 text-sky-600" /><h3 className="mt-4 font-serif text-xl font-semibold">Kararı hızlandırır</h3><p className="mt-2 text-sm leading-6 text-slate-600">Planlayıcı ve operatör aynı resmi gördüğünde, iş beklemeden ilerler.</p></div></div></div></section>
      <section id="akış" className="mx-auto max-w-7xl px-5 py-20 md:px-10 md:py-28"><div className="grid gap-12 md:grid-cols-[1fr_1.4fr] md:items-end"><div><p className="eyebrow">Tek akış</p><h2 className="mt-3 font-serif text-4xl font-semibold leading-tight text-[#10233D]">Siparişten sevkiyata,<br />görünür bir yol.</h2></div><p className="max-w-lg text-base leading-7 text-slate-600">Üretim Yönetimi, işletmenizdeki gerçek ritme ayak uydurur. Önce ne teslim edilecek, sonra ne üretilecek, şimdi hatta ne oluyor.</p></div><div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-3"><div className="bg-white p-7"><span className="font-mono text-xs text-sky-600">01</span><Factory className="mt-10 size-7 text-[#10233D]" /><h3 className="mt-5 font-serif text-2xl font-semibold">Sipariş</h3><p className="mt-2 text-sm leading-6 text-slate-600">Müşteri talebini, terminini ve önceliğini kaybetmeden takip edin.</p></div><div className="bg-white p-7"><span className="font-mono text-xs text-sky-600">02</span><Layers3 className="mt-10 size-7 text-[#10233D]" /><h3 className="mt-5 font-serif text-2xl font-semibold">Plan</h3><p className="mt-2 text-sm leading-6 text-slate-600">İş emirlerini güne ve istasyona göre üretim ritmine yerleştirin.</p></div><div className="bg-[#10233D] p-7 text-white"><span className="font-mono text-xs text-sky-300">03</span><Gauge className="mt-10 size-7 text-sky-300" /><h3 className="mt-5 font-serif text-2xl font-semibold">Yürüt</h3><p className="mt-2 text-sm leading-6 text-slate-300">Hat üzerindeki ilerlemeyi güncelleyin, gecikmeyi erkenden görün.</p></div></div></section>
      <section id="hakkinda" className="bg-[#10233D] text-white"><div className="mx-auto flex max-w-7xl flex-col justify-between gap-10 px-5 py-20 md:flex-row md:items-end md:px-10 md:py-24"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-sky-300">Dijital dönüşüm · Üretim yönetimi</p><h2 className="mt-4 max-w-2xl font-serif text-4xl font-semibold leading-tight md:text-5xl">Üretim işletmeleri için teknoloji, sahadaki işi kolaylaştırdığı sürece değerlidir.</h2></div><Link href="/sign-up" className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-sky-300" data-testid="link-footer-start">Üretime başlayın <ArrowRight className="size-4" /></Link></div></section>
    </main><footer className="bg-[#10233D] px-5 pb-8 text-slate-400 md:px-10"><div className="mx-auto flex max-w-7xl flex-col justify-between gap-3 border-t border-white/10 pt-6 text-xs md:flex-row"><span>© {new Date().getFullYear()} Üretim</span><span>Digital Transformation in Manufacturing Enterprises</span></div></footer>
  </div>;
}

function SignUpPage() {
  const { isLoaded, signUp } = useSignUp();
  const { setActive } = useClerk();
  const [, setLocation] = useLocation();
  const [step, setStep] = useState<'details' | 'verification'>('details');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', code: '' });
  const isCallback = window.location.pathname.endsWith('/sso-callback');
  const isEmployeeInvitation = new URLSearchParams(window.location.search).has('__clerk_ticket');
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const friendlyError = (reason: unknown) => {
    if (reason instanceof Error) return reason.message;
    if (reason && typeof reason === 'object' && 'errors' in reason && Array.isArray(reason.errors)) {
      return reason.errors.map((item) => typeof item === 'object' && item && 'longMessage' in item ? String(item.longMessage) : '').filter(Boolean).join(' ');
    }
    return 'Kayıt sırasında bir hata oluştu. Bilgilerinizi kontrol edip tekrar deneyin.';
  };
  const activateSession = async (sessionId?: string | null) => {
    if (!sessionId) throw new Error('Hesap oluşturuldu ancak oturum başlatılamadı. Lütfen giriş yapın.');
    await setActive({ session: sessionId });
    setLocation('/dashboard');
  };
  const createAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isLoaded || !signUp) return;
    setPending(true);
    setError('');
    try {
      const signUpParams = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        emailAddress: form.email.trim(),
        password: form.password,
      };
      let created;
      try {
        created = await signUp.create(buildClerkSignUpParams(signUpParams));
      } catch (reason) {
        if (!isUnsupportedClerkNameParameterError(reason)) throw reason;
        created = await signUp.create(buildClerkSignUpMetadataFallbackParams(signUpParams));
      }
      if (created.status === 'complete') {
        await activateSession(created.createdSessionId);
      } else {
        await signUp.prepareEmailAddressVerification({ strategy: 'email_code' });
        setStep('verification');
      }
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setPending(false);
    }
  };
  const verifyEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isLoaded || !signUp) return;
    setPending(true);
    setError('');
    try {
      const verified = await signUp.attemptEmailAddressVerification({ code: form.code.trim() });
      if (verified.status !== 'complete') throw new Error('E-posta doğrulanamadı. Kodu kontrol edip tekrar deneyin.');
      await activateSession(verified.createdSessionId);
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setPending(false);
    }
  };
  const continueWithGoogle = async () => {
    if (!isLoaded || !signUp) return;
    setPending(true);
    setError('');
    try {
      await signUp.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: `${basePath}/sign-up/sso-callback`,
        redirectUrlComplete: `${basePath}/dashboard`,
      });
    } catch (reason) {
      setError(friendlyError(reason));
      setPending(false);
    }
  };

  if (isCallback) return <div className="grid min-h-[100dvh] place-items-center bg-[#F4F7FA]"><AuthenticateWithRedirectCallback /></div>;
  if (isEmployeeInvitation) {
    const invitationId = new URLSearchParams(window.location.search).get('employee_invitation_id');
    const invitationQuery = invitationId ? `?employee_invitation_id=${encodeURIComponent(invitationId)}` : '';
    const invitationRedirect = invitationId ? `${basePath}/?employee_invitation_id=${encodeURIComponent(invitationId)}` : undefined;
    return <div className="grid min-h-[100dvh] place-items-center bg-[#F4F7FA] px-4 py-8"><NativeAuthCard><ClerkSignUp appearance={nativeAuthAppearance} routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in${invitationQuery}`} signInForceRedirectUrl={invitationRedirect} /></NativeAuthCard></div>;
  }

  return <div className="grid min-h-[100dvh] place-items-center bg-[#F4F7FA] px-4 py-8">
    <section className="w-full max-w-[440px] rounded-2xl border border-slate-200 bg-white p-6 shadow-xl md:p-8">
      <div className="flex justify-center"><Brand /></div>
      <div className="mt-7 text-center">
        <h1 className="text-xl font-semibold text-[#10233D]">{step === 'verification' ? 'E-posta adresinizi doğrulayın' : 'Hesabınızı oluşturun'}</h1>
        <p className="mt-2 text-sm text-slate-500">{step === 'verification' ? `${form.email} adresine gönderilen kodu girin.` : 'Kayıt sırasında adınızı ve soyadınızı ekleyin; hesabınızda bu ad gösterilsin.'}</p>
      </div>
      {step === 'details' ? <>
        <button type="button" onClick={continueWithGoogle} disabled={!isLoaded || pending} className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white text-sm font-semibold text-[#10233D] hover:bg-slate-50 disabled:opacity-50" data-testid="button-signup-google"><span className="font-bold text-[#4285F4]">G</span> Google ile devam et</button>
        <div className="my-5 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" /> veya e-posta ile <span className="h-px flex-1 bg-slate-200" /></div>
        <form className="space-y-3" onSubmit={createAccount}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="mb-1 block text-xs font-semibold text-[#10233D]">Ad</span><input required autoComplete="given-name" value={form.firstName} onChange={(event) => update('firstName', event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" data-testid="input-signup-first-name" /></label>
            <label><span className="mb-1 block text-xs font-semibold text-[#10233D]">Soyad</span><input required autoComplete="family-name" value={form.lastName} onChange={(event) => update('lastName', event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" data-testid="input-signup-last-name" /></label>
          </div>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-[#10233D]">E-posta adresi</span><input required type="email" autoComplete="email" value={form.email} onChange={(event) => update('email', event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" data-testid="input-signup-email" /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-[#10233D]">Şifre</span><input required type="password" autoComplete="new-password" value={form.password} onChange={(event) => update('password', event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" data-testid="input-signup-password" /></label>
          {error ? <p role="alert" className="text-sm text-red-700" data-testid="text-signup-error">{error}</p> : null}
          <button type="submit" disabled={!isLoaded || pending} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#087EAF] text-sm font-semibold text-white hover:bg-[#076C95] disabled:opacity-50" data-testid="button-create-account">{pending ? 'İşleniyor…' : 'Hesap oluştur'}</button>
        </form>
      </> : <form className="mt-6 space-y-3" onSubmit={verifyEmail}>
        <label className="block"><span className="mb-1 block text-xs font-semibold text-[#10233D]">Doğrulama kodu</span><input required autoComplete="one-time-code" inputMode="numeric" value={form.code} onChange={(event) => update('code', event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm tracking-[.2em] outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" data-testid="input-signup-verification-code" /></label>
        {error ? <p role="alert" className="text-sm text-red-700" data-testid="text-signup-error">{error}</p> : null}
        <button type="submit" disabled={!isLoaded || pending} className="flex h-10 w-full items-center justify-center rounded-md bg-[#087EAF] text-sm font-semibold text-white hover:bg-[#076C95] disabled:opacity-50" data-testid="button-verify-signup">{pending ? 'Doğrulanıyor…' : 'E-postayı doğrula'}</button>
        <div className="flex justify-between text-xs"><button type="button" disabled={pending} onClick={() => { setStep('details'); setError(''); }} className="font-medium text-slate-500 hover:text-slate-800">Bilgileri düzenle</button><button type="button" disabled={!isLoaded || pending} onClick={async () => { try { setPending(true); await signUp?.prepareEmailAddressVerification({ strategy: 'email_code' }); setError(''); } catch (reason) { setError(friendlyError(reason)); } finally { setPending(false); } }} className="font-semibold text-[#087EAF] hover:text-[#076C95]">Kodu yeniden gönder</button></div>
      </form>}
      <p className="mt-6 text-center text-sm text-slate-500">Zaten hesabınız var mı? <Link href="/sign-in" className="font-semibold text-[#087EAF] hover:underline" data-testid="link-signup-signin">Giriş yapın</Link></p>
    </section>
  </div>;
}

function Protected({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div className="grid min-h-[100dvh] place-items-center bg-background"><div className="skeleton h-8 w-36 rounded-md" /></div>;
  if (!isSignedIn) return <Redirect to="/" />;
  return <AppShell><Suspense fallback={<RouteLoading />}>{children}</Suspense></AppShell>;
}
function RouteLoading() {
  return <div className="grid min-h-[45vh] place-items-center" role="status" aria-live="polite">
    <div className="flex items-center gap-3 text-sm text-muted-foreground"><span className="size-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />Sayfa yükleniyor…</div>
  </div>;
}
function useSignedInOrganization() {
  return useSignedInOrganizationContext();
}
function OrganizationContextError({ retry }: { retry: () => void }) {
  return <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
    <p>Erişim bilgileri yüklenemedi.</p>
    <button type="button" onClick={retry} className="mt-3 h-8 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold hover:bg-amber-100" data-testid="button-retry-organization-context">
      Yeniden dene
    </button>
  </div>;
}
function OrganizationLoading() {
  return <div className="grid min-h-[100dvh] place-items-center bg-background" data-testid="status-organization-routing"><div className="space-y-3"><div className="skeleton h-8 w-44 rounded-md" /><div className="skeleton h-4 w-28 rounded-md" /></div></div>;
}
function EmployeeInvitationGate({ children }: { children: React.ReactNode }) {
  const { isLoaded, user } = useUser();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const organization = useSignedInOrganization();
  const { mutateAsync: acceptEmailInvitation } = useAcceptEmployeeEmailInvitation();
  const [acceptedInvitation, setAcceptedInvitation] = useState<{ userId: string; invitationId: string } | null>(null);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const inFlightId = useRef<string | null>(null);
  const rawInvitationId = user?.publicMetadata?.employeeInvitationId;
  const invitationIdFromRedirect = new URLSearchParams(window.location.search).get('employee_invitation_id');
  const invitationId = invitationIdFromRedirect || (typeof rawInvitationId === 'string' ? rawInvitationId : null);
  const acceptedForCurrentUser = acceptedInvitation?.userId === user?.id && acceptedInvitation?.invitationId === invitationId;
  const inFlightKey = user && invitationId ? `${user.id}:${invitationId}` : null;

  useEffect(() => {
    if (!isLoaded || !user || !invitationId || acceptedForCurrentUser || inFlightId.current === inFlightKey) return;
    const currentUserId = user.id;
    inFlightId.current = inFlightKey;
    setError('');
    void acceptEmailInvitation({ data: { invitationId } }).then((context) => {
      queryClient.setQueryData(getGetOrganizationContextQueryKey(), context);
      setAcceptedInvitation({ userId: currentUserId, invitationId });
      setLocation(context.isOwner ? '/dashboard' : employeeHomePath(context.employee));
    }).catch((reason) => {
      setError(getEmployeeInvitationErrorMessage(reason));
    }).finally(() => {
      if (inFlightId.current === inFlightKey) inFlightId.current = null;
    });
  }, [acceptEmailInvitation, acceptedForCurrentUser, inFlightKey, invitationId, isLoaded, queryClient, retryCount, setLocation, user]);

  if (!isLoaded) return <OrganizationLoading />;
  if (user && invitationId && !acceptedForCurrentUser && error) return <div className="grid min-h-[100dvh] place-items-center bg-background px-4" data-testid="status-employee-invitation-error">
    <section className="max-w-md space-y-4 rounded-xl border border-border bg-card p-6 text-center shadow-sm">
      <h1 className="text-lg font-semibold">Çalışan daveti tamamlanamadı</h1>
      <p className="text-sm leading-6 text-muted-foreground">{error} Şirket sahibinden yeni bir davet istemeniz gerekebilir.</p>
      <button type="button" className="h-9 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60" onClick={() => { setError(''); setRetryCount((count) => count + 1); }} data-testid="button-retry-employee-invitation">Yeniden dene</button>
    </section>
  </div>;
  if (user && invitationId && !acceptedForCurrentUser) return <OrganizationLoading />;
  if (isMembershipInvitationRequiredError(organization.error)) return <MembershipInvitationPage />;
  return <>{children}</>;
}
function DashboardGate() {
  const context = useSignedInOrganization();
  if (context.isPending) return <OrganizationLoading />;
  if (context.isError) return <Redirect to="/organization" />;
  if (
    !context.data.isOwner &&
    !canEmployeeAccessMenu(context.data.employee?.role ?? 'viewer', context.data.employee?.menuPermissions, 'dashboard', 'view')
  ) {
    return <Redirect to={employeeHomePath(context.data.employee)} />;
  }
  const showCommercial = context.data.isOwner ||
    canEmployeeAccessMenu(
      context.data.employee?.role ?? 'viewer',
      context.data.employee?.menuPermissions,
      'orders',
      'view',
    );
  const showPlanning = context.data.isOwner ||
    canEmployeeAccessMenu(
      context.data.employee?.role ?? 'viewer',
      context.data.employee?.menuPermissions,
      'planning',
      'view',
    );
  const showStock = context.data.isOwner ||
    canEmployeeAccessMenu(
      context.data.employee?.role ?? 'viewer',
      context.data.employee?.menuPermissions,
      'stock',
      'view',
    );
  const showWorkOrders = context.data.isOwner ||
    canEmployeeAccessMenu(
      context.data.employee?.role ?? 'viewer',
      context.data.employee?.menuPermissions,
      'workOrders',
      'view',
    );
  return <DashboardPage showCommercial={showCommercial} showPlanning={showPlanning} showStock={showStock} showWorkOrders={showWorkOrders} />;
}
function EmployeeMenuGate({ menus, children }: { menus: EmployeeMenuKey[]; children: React.ReactNode }) {
  const context = useSignedInOrganization();
  if (context.isPending) return <OrganizationLoading />;
  if (context.isError) return <OrganizationContextError retry={() => { void context.refetch(); }} />;
  if (context.data.isOwner) return <>{children}</>;
  const employee = context.data.employee;
  if (employee && menus.some((menu) => canEmployeeAccessMenu(employee.role, employee.menuPermissions, menu, 'view'))) {
    return <>{children}</>;
  }
  return <div className="rounded-lg border border-amber-200 bg-amber-50 p-5" data-testid="status-menu-access-denied"><p className="text-sm font-semibold text-amber-950">Bu menüye erişim izniniz yok.</p><p className="mt-1 text-xs leading-5 text-amber-900">Erişim için firma sahibinizle iletişime geçin.</p></div>;
}
function StockAccessRoute() {
  const context = useSignedInOrganization();
  if (context.isPending) return <OrganizationLoading />;
  if (context.isError) return <OrganizationContextError retry={() => { void context.refetch(); }} />;
  const employee = context.data.employee;
  const role = employee?.role ?? 'viewer';
  const readOnly = !context.data.isOwner && role !== 'admin';
  const canEdit = context.data.isOwner ||
    canEmployeeAccessMenu(role, employee?.menuPermissions, 'stock', 'edit');
  const canManageBarcodeGeneration = canEdit && (context.data.isOwner || role === 'admin');
  return <StockPage
    readOnly={readOnly}
    canEdit={canEdit}
    canManageBarcodeGeneration={canManageBarcodeGeneration}
  />;
}
function ClerkCacheInvalidator() {
  const { addListener } = useClerk(); const client = useQueryClient(); const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => { const unsubscribe = addListener(({ user }) => {
    const id = user?.id ?? null;
    if (id) bindDatabaseEnvironmentToUser(id);
    else if (previous.current) clearDatabaseEnvironment();
    if (previous.current !== undefined && previous.current !== id) client.clear();
    previous.current = id;
  }); return unsubscribe; }, [addListener, client]);
  return null;
}

function GmailOAuthContextRecovery() {
  const { isLoaded, isSignedIn } = useAuth();
  const client = useQueryClient();
  const outcome = new URLSearchParams(window.location.search).get('gmailConnection');
  const returnEnvironment = gmailOAuthReturnDatabaseEnvironment(window.location.search);

  useEffect(() => {
    if (!returnEnvironment || !isLoaded || !isSignedIn) return;
    void client.resetQueries({
      queryKey: getGetOrganizationContextQueryKey(),
      exact: true,
    });
    if (outcome === 'connected') {
      client.setQueryData(getGetMailAuthorizationAlertQueryKey(), {
        reauthorizationRequired: false,
      });
      void client.invalidateQueries({
        queryKey: getGetMailAuthorizationAlertQueryKey(),
        exact: true,
      });
      void client.invalidateQueries({
        queryKey: getGetMailIntegrationConnectionQueryKey(),
        exact: true,
      });
    }
  }, [client, isLoaded, isSignedIn, outcome, returnEnvironment]);

  return null;
}

function SessionIdleLogoutGuard() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    const activityKey = 'fvys:last-session-activity:v1';
    const idleLimitMs = 3 * 60 * 1000;
    const redirectUrl = `${window.location.origin}${basePath || ''}/`;
    let lastActivityAt = Date.now();
    let lastPersistAt = 0;
    let timer: number | undefined;
    let signingOut = false;

    const persistActivity = (timestamp: number) => {
      lastActivityAt = Math.max(lastActivityAt, timestamp);
      if (timestamp - lastPersistAt >= 1000) {
        try {
          localStorage.setItem(activityKey, String(timestamp));
          lastPersistAt = timestamp;
        } catch {
          // The local timer still works when browser storage is unavailable.
        }
      }
      scheduleLogout();
    };

    const logout = () => {
      if (signingOut) return;
      signingOut = true;
      void signOut({ redirectUrl }).catch(() => {
        signingOut = false;
        lastActivityAt = Date.now() - idleLimitMs + 15_000;
        scheduleLogout();
      });
    };

    function scheduleLogout() {
      if (timer !== undefined) window.clearTimeout(timer);
      const remaining = idleLimitMs - (Date.now() - lastActivityAt);
      if (remaining <= 0) {
        logout();
        return;
      }
      timer = window.setTimeout(scheduleLogout, remaining);
    }

    const onActivity = () => {
      if (!signingOut) persistActivity(Date.now());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== activityKey || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp) && timestamp > 0) {
        lastActivityAt = Math.max(lastActivityAt, timestamp);
        scheduleLogout();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') scheduleLogout();
    };

    persistActivity(lastActivityAt);
    for (const eventName of ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart', 'wheel']) {
      document.addEventListener(eventName, onActivity, { passive: true });
    }
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      for (const eventName of ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart', 'wheel']) {
        document.removeEventListener(eventName, onActivity);
      }
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isLoaded, isSignedIn, signOut]);

  return null;
}

function ClerkAppContent() {
  return <QueryClientProvider client={queryClient}><SessionIdleLogoutGuard /><ClerkCacheInvalidator /><GmailOAuthContextRecovery /><DatabaseEnvironmentRecovery /><EmployeeInvitationGate><Routes /></EmployeeInvitationGate><SupportContactEdgeMenu whatsappUrl={supportWhatsappUrl} edge="right" /></QueryClientProvider>;
}

function Routes() {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}><Suspense fallback={<RouteLoading />}><Switch>
    <Route path="/" component={LandingPage} />
    <Route path="/sign-in/*?" component={SignInPage} />
    <Route path="/sign-up/*?" component={SignUpPage} />
    <Route path="/dashboard"><Protected><DashboardGate /></Protected></Route>
    <Route path="/orders"><Protected><EmployeeMenuGate menus={['orders']}><OrdersPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/orders/:id"><Protected><EmployeeMenuGate menus={['orders']}><OrderDetailPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/work-orders"><Protected><EmployeeMenuGate menus={['workOrders']}><WorkOrdersPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/work-orders/:id"><Protected><EmployeeMenuGate menus={['workOrders', 'operations']}><WorkOrderDetailPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/operations"><Protected><EmployeeMenuGate menus={['operations']}><OperationsPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/planning"><Protected><EmployeeMenuGate menus={['planning']}><MrpPlanningPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/settings"><Protected><EmployeeMenuGate menus={['settings']}><SettingsPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/production"><Protected><EmployeeMenuGate menus={['definitions']}><ComingSoonPage title="Üretim" icon={Factory} description="Hat performansı, duruşlar ve vardiya görünümü için merkezi üretim modülü hazırlanıyor." /></EmployeeMenuGate></Protected></Route>
    <Route path="/quality-dashboard"><Protected><EmployeeMenuGate menus={['quality']}><QualityDashboardPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/quality"><Protected><EmployeeMenuGate menus={['quality']}><QualityPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/recipes"><Protected><EmployeeMenuGate menus={['recipes']}><RecipesPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/mrp-recipes"><Protected><EmployeeMenuGate menus={['mrpRecipes']}><MrpRecipesPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/definitions"><Protected><EmployeeMenuGate menus={['definitions']}><ProductionDefinitionsPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/organization"><Protected><EmployeeMenuGate menus={['organization']}><OrganizationPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/accounts"><Protected><EmployeeMenuGate menus={['accounts']}><AccountsPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/stock"><Protected><EmployeeMenuGate menus={['stock']}><StockAccessRoute /></EmployeeMenuGate></Protected></Route>
    <Route path="/receiving"><Protected><EmployeeMenuGate menus={['stock']}><GoodsReceivingPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/shipments"><Protected><EmployeeMenuGate menus={['shipments']}><ShipmentsPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/invoices"><Protected><EmployeeMenuGate menus={['invoices']}><InvoicesPage /></EmployeeMenuGate></Protected></Route>
    <Route path="/reports"><Protected><EmployeeMenuGate menus={['reports']}><ReportsPage /></EmployeeMenuGate></Protected></Route>
    <Route component={NotFound} />
  </Switch></Suspense></ErrorBoundary>;
}

function App() {
  return <WouterRouter base={basePath}><ThemeProvider><ClerkProvider publishableKey={clerkPubKey} proxyUrl={clerkProxyUrl} appearance={appearance} signInUrl={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} localization={{ signIn: { start: { title: 'Tekrar hoş geldiniz', subtitle: 'Hesabınıza giriş yapın' } }, signUp: { start: { title: 'Hesabınızı oluşturun', subtitle: 'Üretim operasyonunuzu görünür kılın' } } }} routerPush={(to) => navigateClerk(to)} routerReplace={(to) => navigateClerk(to, true)}><ClerkAppContent /></ClerkProvider></ThemeProvider></WouterRouter>;
}

export default App;
