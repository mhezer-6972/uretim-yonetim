import { useState, type FormEvent } from 'react';
import { SignIn, useAuth, useClerk } from '@clerk/react';
import { useSignIn } from '@clerk/react/legacy';
import { Link, Redirect, useLocation } from 'wouter';
import { SiApple, SiGithub, SiGoogle, SiX } from 'react-icons/si';
import { Brand } from '@/components/brand';
import { NativeAuthCard, nativeAuthAppearance } from '@/components/native-auth-card';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const providers = [
  { strategy: 'oauth_apple', label: 'Apple', Icon: SiApple },
  { strategy: 'oauth_github', label: 'GitHub', Icon: SiGithub },
  { strategy: 'oauth_google', label: 'Google', Icon: SiGoogle },
  { strategy: 'oauth_x', label: 'X', Icon: SiX },
] as const;

function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'errors' in error && Array.isArray(error.errors)) {
    const messages = error.errors.map((item: { code?: string; longMessage?: string }) => {
      if (item.code === 'form_identifier_not_found') return 'Bu e-posta adresiyle kayıtlı bir hesap bulunamadı.';
      if (item.code === 'form_password_incorrect') return 'Şifre yanlış. Lütfen yeniden deneyin.';
      if (item.code === 'too_many_requests') return 'Çok fazla deneme yapıldı. Biraz bekleyip yeniden deneyin.';
      return item.longMessage;
    }).filter(Boolean);
    if (messages.length) return messages.join(' ');
  }
  return 'Giriş başlatılamadı. Lütfen yeniden deneyin.';
}

export default function SignInPage() {
  const { isLoaded, signIn } = useSignIn();
  const { isSignedIn } = useAuth();
  const { setActive } = useClerk();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nativeContinuation, setNativeContinuation] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const invitationId = new URLSearchParams(window.location.search).get('employee_invitation_id');
  const invitationQuery = invitationId ? `?employee_invitation_id=${encodeURIComponent(invitationId)}` : '';
  const invitationRedirect = invitationId ? `${basePath}/${invitationQuery}` : undefined;
  const isStart = window.location.pathname.replace(/\/$/, '') === `${basePath}/sign-in`;
  const isPasswordStep = window.location.pathname.replace(/\/$/, '') === `${basePath}/sign-in/factor-one`
    && signIn?.status === 'needs_first_factor'
    && signIn.supportedFirstFactors?.some((factor) => factor.strategy === 'password')
    && !nativeContinuation;

  async function continueWithEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isLoaded || !signIn || pending) return;
    setPending(true);
    setError('');
    setNativeContinuation(false);
    setPassword('');
    try {
      // Start with the identifier only. Clerk owns password verification and
      // any required MFA/device checks on the following screen.
      const attempt = await signIn.create({ identifier: email.trim() });
      if (attempt.status === 'complete' && attempt.createdSessionId) {
        await setActive({ session: attempt.createdSessionId });
        setLocation(`/${invitationQuery}`);
      } else {
        setLocation(`/sign-in/factor-one${invitationQuery}`);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  async function continueWithProvider(strategy: typeof providers[number]['strategy']) {
    if (!isLoaded || !signIn || pending) return;
    setPending(true);
    setError('');
    try {
      await signIn.authenticateWithRedirect({
        strategy,
        redirectUrl: `${basePath}/sign-in/sso-callback${invitationQuery}`,
        redirectUrlComplete: invitationRedirect ?? `${basePath}/`,
      });
    } catch (reason) {
      setError(errorMessage(reason));
      setPending(false);
    }
  }

  async function verifyPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isLoaded || !signIn || pending) return;
    setPending(true);
    setError('');
    try {
      const attempt = await signIn.attemptFirstFactor({ strategy: 'password', password });
      setPassword('');
      if (attempt.status === 'complete' && attempt.createdSessionId) {
        await setActive({ session: attempt.createdSessionId });
        setLocation(`/${invitationQuery}`);
      } else {
        // Keep Clerk in control of any required additional security checks.
        setNativeContinuation(true);
      }
    } catch (reason) {
      setPassword('');
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  async function resetPassword() {
    if (!isLoaded || !signIn?.identifier || pending) return;
    setPending(true);
    setError('');
    try {
      await signIn.create({ strategy: 'reset_password_email_code', identifier: signIn.identifier });
      setNativeContinuation(true);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  if (isSignedIn) return <Redirect to={`/${invitationQuery}`} />;

  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[#F4F7FA] px-4 py-8">
      {!isStart && !isPasswordStep ? (
        <NativeAuthCard>
          <SignIn appearance={nativeAuthAppearance} routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up${invitationQuery}`} forceRedirectUrl={invitationRedirect} />
        </NativeAuthCard>
      ) : (
        <section className="w-full max-w-[440px] rounded-2xl border border-slate-200 bg-white p-6 shadow-xl md:p-8" aria-labelledby="signin-heading">
          <div className="flex justify-center"><Brand /></div>
          <div className="mt-7 text-center">
            <h1 id="signin-heading" className="text-xl font-semibold text-[#10233D]">{isPasswordStep ? 'Şifrenizi girin' : 'Tekrar hoş geldiniz'}</h1>
            <p className="mt-2 text-sm text-slate-500">{isPasswordStep ? signIn?.identifier : 'Devam etmek için e-posta adresinizi girin.'}</p>
          </div>
          {!isPasswordStep ? <><div className="mt-6 grid grid-cols-4 gap-2">
            {providers.map(({ strategy, label, Icon }) => (
              <button key={strategy} type="button" title={`${label} ile devam et`} aria-label={`${label} ile devam et`} disabled={!isLoaded || pending} onClick={() => void continueWithProvider(strategy)} className="flex h-10 items-center justify-center rounded-md border border-slate-200 text-[#10233D] hover:bg-slate-50 disabled:opacity-50">
                <Icon aria-hidden="true" className="size-4" />
              </button>
            ))}
          </div>
          <div className="my-5 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" /> veya <span className="h-px flex-1 bg-slate-200" /></div></> : null}
          <form onSubmit={isPasswordStep ? verifyPassword : continueWithEmail} className={`space-y-4 ${isPasswordStep ? 'mt-6' : ''}`} data-testid={isPasswordStep ? 'form-signin-password' : 'form-signin-email'}>
            {isPasswordStep ? <div>
              <label htmlFor="signin-password" className="mb-1.5 block text-sm font-semibold text-[#10233D]">Şifre</label>
              <input id="signin-password" type="password" name="password" autoComplete="current-password" required autoFocus value={password} onChange={(event) => setPassword(event.target.value)} disabled={pending} className="h-11 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm text-[#172A42] outline-none focus:border-[#087EAF] focus:ring-2 focus:ring-sky-100" data-testid="input-signin-password" />
              <button type="button" onClick={() => void resetPassword()} disabled={pending} className="mt-2 text-sm font-semibold text-[#087EAF]">Şifremi unuttum</button>
            </div> : <div>
              <label htmlFor="signin-email" className="mb-1.5 block text-sm font-semibold text-[#10233D]">E-posta adresi</label>
              <input id="signin-email" type="email" name="email" autoComplete="username" required autoFocus value={email} onChange={(event) => setEmail(event.target.value)} disabled={pending} className="h-11 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 text-sm text-[#172A42] outline-none focus:border-[#087EAF] focus:ring-2 focus:ring-sky-100" data-testid="input-signin-email" />
            </div>}
            {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
            <button type="submit" disabled={!isLoaded || pending} className="h-11 w-full rounded-md bg-[#087EAF] text-sm font-semibold text-white hover:bg-[#076C95] disabled:opacity-50" data-testid="button-signin-continue">{pending ? 'Devam ediliyor…' : 'Devam et'}</button>
          </form>
          {isPasswordStep ? <Link href={`/sign-in${invitationQuery}`} onClick={() => { setPassword(''); setError(''); }} className="mt-4 block text-center text-sm font-semibold text-[#087EAF]">E-posta adresini değiştir</Link> : null}
          <p className="mt-6 text-center text-sm text-slate-500">Hesabınız yok mu? <Link href={`/sign-up${invitationQuery}`} className="font-semibold text-[#087EAF]">Hesap oluşturun</Link></p>
        </section>
      )}
    </div>
  );
}
