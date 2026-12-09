import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetMailIntegrationConnectionQueryKey,
  getGetMailAuthorizationAlertQueryKey,
  getGetMailIntegrationSettingsQueryKey,
  getGetMailOrderImportsQueryKey,
  useCreateMailIntegrationConnection,
  useCreateMailIntegrationSender,
  useDeleteMailIntegrationConnection,
  useDeleteMailIntegrationSender,
  useGetMailIntegrationConnection,
  useGetMailIntegrationSettings,
  useGetMailOrderImports,
  useTestImapMailConnection,
  useSaveImapMailConnection,
  useDeleteImapMailConnection,
  useUpdateMailIntegrationSettings,
} from '@workspace/api-client-react';
import type { MailIntegrationSettingsPatch } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { displayedDatabaseEnvironment } from '@/lib/database-environment';

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function useMailboxConnection() {
  const testEnvironment = displayedDatabaseEnvironment() === 'test';
  const connection = useGetMailIntegrationConnection({
    query: {
      enabled: !testEnvironment,
      queryKey: getGetMailIntegrationConnectionQueryKey(),
    },
  });
  return { connection, testEnvironment };
}

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-border bg-card shadow-sm ${className}`}>{children}</section>;
}

function MailboxConnectionControls() {
  const client = useQueryClient();
  const { connection, testEnvironment } = useMailboxConnection();
  const connect = useCreateMailIntegrationConnection();
  const disconnect = useDeleteMailIntegrationConnection();
  const [actionError, setActionError] = useState('');
  const [callbackFeedback, setCallbackFeedback] = useState('');
  const [callbackFeedbackTone, setCallbackFeedbackTone] = useState<'neutral' | 'success' | 'error'>('neutral');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('gmailConnection');
    if (!outcome) return;
    const messages: Record<string, string> = {
      connected: 'Şirket Gmail hesabı bağlandı.',
      cancelled: 'Gmail bağlantı işlemi iptal edildi.',
      reauthorization_required: 'Google yeniden yetkilendirme istedi. Gmail hesabını yeniden bağlayın.',
      error: 'Gmail bağlantısı tamamlanamadı. Ayarları kontrol edip yeniden deneyin.',
    };
    let cancelled = false;
    if (outcome === 'connected') {
      setCallbackFeedback('Gmail bağlantısı doğrulanıyor…');
      setCallbackFeedbackTone('neutral');
      void Promise.all([
        client.invalidateQueries({ queryKey: getGetMailIntegrationConnectionQueryKey() }),
        client.invalidateQueries({ queryKey: getGetMailAuthorizationAlertQueryKey() }),
      ]).then(() => {
        if (cancelled) return;
        const verified = client.getQueryData<{
          connected: boolean;
          error?: string | null;
        }>(getGetMailIntegrationConnectionQueryKey());
        const connectionQueryState = client.getQueryState(
          getGetMailIntegrationConnectionQueryKey(),
        );
        if (connectionQueryState?.status === 'success' && verified?.connected) {
          setCallbackFeedback('Şirket Gmail hesabı bağlandı ve doğrulandı.');
          setCallbackFeedbackTone('success');
        } else {
          setCallbackFeedback(
            verified?.error ??
              'Google yetkilendirmesi tamamlandı ancak Gmail bağlantısı doğrulanamadı.',
          );
          setCallbackFeedbackTone('error');
        }
      }).catch(() => {
        if (cancelled) return;
        setCallbackFeedback('Gmail bağlantı durumu doğrulanamadı. Yeniden deneyin.');
        setCallbackFeedbackTone('error');
      });
    } else {
      setCallbackFeedback(messages[outcome] ?? '');
      setCallbackFeedbackTone(outcome === 'cancelled' ? 'neutral' : 'error');
    }
    params.delete('gmailConnection');
    const nextUrl = `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
    return () => {
      cancelled = true;
    };
  }, [client]);

  const invalidateMailQueries = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: getGetMailIntegrationSettingsQueryKey() }),
      client.invalidateQueries({ queryKey: getGetMailIntegrationConnectionQueryKey() }),
      client.invalidateQueries({ queryKey: getGetMailOrderImportsQueryKey() }),
      client.invalidateQueries({ queryKey: getGetMailAuthorizationAlertQueryKey() }),
    ]);
  };

  const startConnection = async () => {
    setActionError('');
    try {
      const result = await connect.mutateAsync({
        data: {
          returnPath: `${window.location.pathname}${window.location.search}${window.location.hash}`,
        },
      });
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gmail bağlantısı başlatılamadı.');
    }
  };

  const removeConnection = async () => {
    if (!window.confirm('Gmail bağlantısını kaldırın mı? Yeni sipariş e-postaları ve otomatik e-posta bildirimleri durdurulur.')) return;
    setActionError('');
    try {
      await disconnect.mutateAsync(undefined);
      setCallbackFeedback('Gmail bağlantısı kaldırıldı.');
      await invalidateMailQueries();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gmail bağlantısı kaldırılamadı.');
    }
  };

  const busy = connect.isPending || disconnect.isPending;
  const usingImap = connection.data?.provider === 'imap';
  const gmailConnected = !usingImap && Boolean(connection.data?.connected);

  if (testEnvironment) {
    return <p role="status" className="max-w-sm rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-900" data-testid="status-gmail-disabled-test">
      Test ortamında Gmail bağlantısı kapalıdır. Gerçek sipariş e-postalarını ve bildirimleri yalnızca Canlı ortamda yönetin.
    </p>;
  }

  if (connection.isLoading) {
    return <span className="text-xs text-muted-foreground">Gmail bağlantısı kontrol ediliyor…</span>;
  }
  return <div className="flex flex-col items-start gap-2 sm:items-end">
    {usingImap && connection.data?.connected
      ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">Hosting IMAP gelen kutusu bağlı · {connection.data.emailAddress}</span>
      : gmailConnected
        ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">Şirket Gmail hesabı bağlı · {connection.data?.emailAddress}</span>
        : <span role="status" className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${connection.data?.reauthorizationRequired ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>{connection.data?.error ?? 'Şirket Gmail hesabı henüz bağlanmadı.'}</span>}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant={gmailConnected ? 'outline' : 'default'} className="h-8 text-xs" disabled={busy} onClick={gmailConnected ? removeConnection : startConnection} data-testid={gmailConnected ? 'button-disconnect-company-gmail' : 'button-connect-company-gmail'}>
        {connect.isPending ? 'Google’a yönlendiriliyor…' : disconnect.isPending ? 'Bağlantı kaldırılıyor…' : gmailConnected ? 'Gmail bağlantısını kaldır' : usingImap ? 'Gmail gelen kutusuna geç' : connection.data?.reauthorizationRequired ? 'Yeniden yetkilendir' : 'Şirket Gmail hesabını bağla'}
      </Button>
    </div>
    {actionError ? <p role="alert" className="max-w-lg text-right text-[10px] text-red-700">{actionError}</p> : null}
    {callbackFeedback ? <p role="status" className={`max-w-lg text-right text-[10px] ${callbackFeedbackTone === 'success' ? 'text-emerald-700' : callbackFeedbackTone === 'error' ? 'text-red-700' : 'text-slate-600'}`}>{callbackFeedback}</p> : null}
    {connection.isError ? <p role="alert" className="text-[10px] text-red-700">Gmail bağlantı durumu yüklenemedi.</p> : null}
  </div>;
}

function useMailSettingsSave() {
  const client = useQueryClient();
  const mutation = useUpdateMailIntegrationSettings();
  const save = (data: MailIntegrationSettingsPatch) => mutation.mutate(
    { data },
    {
      onSuccess: async () => {
        await Promise.all([
          client.invalidateQueries({ queryKey: getGetMailIntegrationSettingsQueryKey() }),
          client.invalidateQueries({ queryKey: getGetMailIntegrationConnectionQueryKey() }),
          client.invalidateQueries({ queryKey: getGetMailOrderImportsQueryKey() }),
          client.invalidateQueries({ queryKey: getGetMailAuthorizationAlertQueryKey() }),
        ]);
      },
    },
  );
  return { mutation, save };
}

function ImapMailboxSettings({ disabled }: { disabled: boolean }) {
  const client = useQueryClient();
  const settings = useGetMailIntegrationSettings();
  const testConnection = useTestImapMailConnection();
  const saveConnection = useSaveImapMailConnection();
  const deleteConnection = useDeleteImapMailConnection();
  const [emailAddress, setEmailAddress] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('993');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setEmailAddress(settings.data?.mailProvider === 'imap' ? settings.data.targetEmail ?? '' : '');
    setHost(settings.data?.imapHost ?? '');
    setPort(String(settings.data?.imapPort ?? 993));
    setUsername(settings.data?.imapUsername ?? '');
  }, [settings.data]);

  const payload = {
    emailAddress: emailAddress.trim().toLowerCase(),
    host: host.trim(),
    port: Number(port),
    username: username.trim(),
    password,
    secure: true,
  };
  const ready = isEmail(payload.emailAddress) && payload.host.length > 0 &&
    Number.isInteger(payload.port) && payload.port >= 1 && payload.port <= 65535 &&
    payload.username.length > 0 && password.length > 0;

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getGetMailIntegrationSettingsQueryKey() }),
    client.invalidateQueries({ queryKey: getGetMailIntegrationConnectionQueryKey() }),
    client.invalidateQueries({ queryKey: getGetMailAuthorizationAlertQueryKey() }),
  ]);

  const test = async () => {
    setError('');
    setFeedback('');
    try {
      await testConnection.mutateAsync({ data: payload });
      setFeedback('IMAP bağlantısı başarılı. Kaydetmek için parolayı tekrar girmeden Kaydet düğmesine basabilirsiniz.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'IMAP bağlantısı doğrulanamadı.');
    }
  };

  const save = async () => {
    setError('');
    setFeedback('');
    try {
      await saveConnection.mutateAsync({ data: payload });
      setPassword('');
      setFeedback('IMAP gelen kutusu kaydedildi. Sipariş e-postası takibini açmak için gönderen yetkilerini kontrol edin.');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'IMAP ayarları kaydedilemedi.');
    }
  };

  const remove = async () => {
    if (!window.confirm('Kayıtlı hosting IMAP posta kutusunu kaldırın mı? Sipariş e-posta takibi de durdurulabilir.')) return;
    setError('');
    setFeedback('');
    try {
      await deleteConnection.mutateAsync(undefined);
      setPassword('');
      setFeedback('IMAP bağlantısı kaldırıldı.');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'IMAP bağlantısı kaldırılamadı.');
    }
  };

  return <Panel>
    <div className="border-b border-border p-4">
      <p className="text-xs font-semibold">Hosting e-postası (IMAP)</p>
      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">Natro ve diğer hosting posta kutularını bağlayın. Natro’da çoğunlukla sunucu adı mail alan adınız, port 993 ve SSL olur; doğru sunucu adını Natro panelinden doğrulayın. Parola şifrelenerek saklanır ve yeniden görüntülenmez.</p>
    </div>
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      <label className="block"><span className="control-label">Hedef gelen kutusu</span><Input type="email" value={emailAddress} onChange={(event) => setEmailAddress(event.target.value)} placeholder="siparis@alanadiniz.com" autoComplete="off" disabled={disabled} data-testid="input-imap-email" /></label>
      <label className="block"><span className="control-label">IMAP sunucusu</span><Input value={host} onChange={(event) => setHost(event.target.value)} placeholder="mail.alanadiniz.com" autoComplete="off" disabled={disabled} data-testid="input-imap-host" /></label>
      <label className="block"><span className="control-label">Port</span><Input type="number" min="1" max="65535" value={port} onChange={(event) => setPort(event.target.value)} disabled={disabled} data-testid="input-imap-port" /></label>
      <label className="block"><span className="control-label">Kullanıcı adı</span><Input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="siparis@alanadiniz.com" autoComplete="username" disabled={disabled} data-testid="input-imap-username" /></label>
      <label className="block sm:col-span-2"><span className="control-label">Posta kutusu parolası</span><Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" disabled={disabled} data-testid="input-imap-password" /><span className="mt-1 block text-[9px] text-muted-foreground">Her kayıtta parola yeniden istenir; parola API yanıtlarında gösterilmez.</span></label>
      <p className="sm:col-span-2 rounded-md bg-slate-50 p-3 text-[10px] text-slate-700">Bağlantı türü: SSL/TLS · Otomatik aktarım: her saat başı. Gelen e-postalar silinmez veya okundu olarak işaretlenmez.</p>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="button" variant="outline" className="h-8 text-xs" disabled={disabled || !ready || testConnection.isPending || saveConnection.isPending} onClick={() => void test()}>{testConnection.isPending ? 'Bağlantı deneniyor…' : 'Gelen kutusunu test et'}</Button>
        <Button type="button" className="h-8 text-xs" disabled={disabled || !ready || saveConnection.isPending || testConnection.isPending} onClick={() => void save()}>{saveConnection.isPending ? 'Kaydediliyor…' : 'IMAP ayarlarını kaydet'}</Button>
        {settings.data?.imapPasswordConfigured ? <Button type="button" variant="outline" className="h-8 text-xs text-red-700" disabled={disabled || deleteConnection.isPending} onClick={() => void remove()}>{deleteConnection.isPending ? 'Kaldırılıyor…' : 'IMAP bağlantısını kaldır'}</Button> : null}
        {settings.data?.mailProvider === 'imap' && settings.data.imapPasswordConfigured ? <span className="text-[10px] font-medium text-emerald-700">IMAP hesabı kayıtlı · {settings.data.targetEmail}</span> : null}
        {error ? <p role="alert" className="w-full text-[10px] text-red-700">{error}</p> : feedback ? <p role="status" className="w-full text-[10px] text-emerald-700">{feedback}</p> : null}
      </div>
    </div>
  </Panel>;
}

export function EmailSettingsPanel() {
  const settings = useGetMailIntegrationSettings();
  const { testEnvironment } = useMailboxConnection();
  const { mutation, save } = useMailSettingsSave();
  const [recipient, setRecipient] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setRecipient(settings.data?.notificationEmail ?? '');
  }, [settings.data?.notificationEmail]);

  const unavailable = testEnvironment || !settings.data?.gmailConnected;
  const notify = !testEnvironment && (settings.data?.notifyOnAutomaticWorkOrder ?? false);
  const updateRecipient = () => {
    setFeedback('');
    save({ notificationEmail: recipient.trim() || null });
    setFeedback('E-posta alıcısı kaydedildi.');
  };
  const toggleNotifications = (enabled: boolean) => {
    setFeedback('');
    save({
      notificationEmail: recipient.trim() || null,
      notifyOnAutomaticWorkOrder: enabled,
    });
  };

  return <div className="max-w-3xl space-y-4">
    <div>
      <p className="eyebrow">Bağlantılar · E-posta</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">E-posta bildirimleri</h1>
      <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Otopilot bir iş emri oluşturduğunda bağlı Gmail hesabı üzerinden tek bir bildirim gönderin. Gelen sipariş kutusu Gmail veya IMAP olabilir; bildirim gönderimi Gmail OAuth kullanır.</p>
    </div>
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div><p className="text-xs font-semibold">Bildirim gönderen Gmail hesabı</p><p className="mt-1 text-[10px] text-muted-foreground">Bu Gmail hesabı yalnızca iş emri bildirimleri içindir; e-posta içeriği bu sayfada açılmaz.</p></div>
         <MailboxConnectionControls />
      </div>
      <div className="space-y-4 p-4">
        <label className="block max-w-lg">
          <span className="control-label">Bildirim alıcısı</span>
          <Input type="email" value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="operasyon@ornekfirma.com" autoComplete="off" disabled={testEnvironment} data-testid="input-email-notification-recipient" />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
          <div><p className="text-xs font-semibold">Otomatik iş emri bildirimi</p><p className="mt-1 text-[10px] text-muted-foreground">Otopilot başarılı bir iş emri oluşturduğunda yukarıdaki adrese özet gönderilir.</p></div>
          <Switch checked={notify} disabled={unavailable || !isEmail(recipient) || mutation.isPending} onCheckedChange={toggleNotifications} data-testid="switch-email-work-order-notifications" aria-label="Otomatik iş emri e-posta bildirimlerini aç" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" className="h-8 text-xs" disabled={unavailable || !isEmail(recipient) || mutation.isPending} onClick={updateRecipient} data-testid="button-save-email-settings">{mutation.isPending ? 'Kaydediliyor…' : 'Alıcıyı kaydet'}</Button>
          {mutation.error ? <p role="alert" className="text-[10px] text-red-700">{mutation.error.message}</p> : feedback ? <p role="status" className="text-[10px] text-emerald-700">{feedback}</p> : null}
        </div>
      </div>
    </Panel>
  </div>;
}

export function MailIntegrationSettingsPanel({ onBack }: { onBack: () => void }) {
  const settings = useGetMailIntegrationSettings();
  const { connection, testEnvironment } = useMailboxConnection();
  const imports = useGetMailOrderImports();
  const { mutation, save } = useMailSettingsSave();
  const client = useQueryClient();
  const addSenderMutation = useCreateMailIntegrationSender();
  const deleteSenderMutation = useDeleteMailIntegrationSender();
  const [sender, setSender] = useState('');
  const [feedback, setFeedback] = useState('');
  const [senderError, setSenderError] = useState('');
  const authorizedSenders = settings.data?.authorizedSenders ?? [];

  const unavailable = testEnvironment || !connection.data?.connected;
  const mailEnabled = !testEnvironment && (settings.data?.mailEnabled ?? false);
  const toggleMail = (enabled: boolean) => {
    setFeedback('');
    save({ mailEnabled: enabled });
    setFeedback(enabled ? 'Sipariş gelen kutusu etkinleştirildi.' : 'Sipariş gelen kutusu kapatıldı.');
  };
  const addAuthorizedSender = async () => {
    const email = sender.trim().toLowerCase();
    setSenderError('');
    setFeedback('');
    try {
      await addSenderMutation.mutateAsync({ data: { email } });
      setSender('');
      setFeedback(`${email} sipariş gönderenleri listesine eklendi.`);
      await client.invalidateQueries({ queryKey: getGetMailIntegrationSettingsQueryKey() });
    } catch (error) {
      setSenderError(error instanceof Error ? error.message : 'Gönderen yetkilendirilemedi.');
    }
  };
  const removeAuthorizedSender = async (authorizedSender: (typeof authorizedSenders)[number]) => {
    const isLastSender = authorizedSenders.length === 1;
    const warning = isLastSender && (mailEnabled || settings.data?.autopilotEnabled)
      ? `Son yetkili adres olan ${authorizedSender.email} kaldırılacak. Sipariş e-posta takibi ve Otopilot da kapanacak. Devam edilsin mi?`
      : `${authorizedSender.email} adresinin sipariş gönderme yetkisi kaldırılsın mı?`;
    if (!window.confirm(warning)) return;
    setSenderError('');
    setFeedback('');
    try {
      const result = await deleteSenderMutation.mutateAsync({ senderId: authorizedSender.id });
      setFeedback(result.mailTrackingDisabled
        ? 'Son gönderici kaldırıldı; sipariş e-posta takibi ve Otopilot kapatıldı.'
        : `${authorizedSender.email} adresinin yetkisi kaldırıldı.`);
      await client.invalidateQueries({ queryKey: getGetMailIntegrationSettingsQueryKey() });
    } catch (error) {
      setSenderError(error instanceof Error ? error.message : 'Gönderen yetkisi kaldırılamadı.');
    }
  };
  return <div className="max-w-4xl space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <Button type="button" variant="outline" size="sm" className="h-8" onClick={onBack} data-testid="button-back-mail-settings">Entegrasyonlara dön</Button>
        <div><p className="eyebrow">Mail entegrasyonu</p><h2 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">Sipariş e-postası gelen kutusu</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Gmail veya hosting IMAP gelen kutusu kullanılabilir. Yalnızca yetki verdiğiniz adreslerden gelen yeni sipariş e-postaları işlenir. Mesajlar silinmez veya okundu olarak işaretlenmez.</p></div>
      </div>
       <MailboxConnectionControls />
    </div>
    <ImapMailboxSettings disabled={testEnvironment} />
    <Panel>
       <div className="border-b border-border p-4"><p className="text-xs font-semibold">Yetkili sipariş gönderenleri</p><p className="mt-1 text-[10px] text-muted-foreground">Firma sahibi veya yönetici adres ekleyebilir ve yetkiyi kaldırabilir. Yeni eklenen adres için yalnızca yetki verildikten sonraki e-postalar dikkate alınır.</p></div>
      <div className="space-y-4 p-4">
         <div className="flex flex-wrap items-end gap-2">
           <label className="block w-full max-w-lg"><span className="control-label">Yetki verilecek e-posta adresi</span><Input type="email" value={sender} onChange={(event) => setSender(event.target.value)} placeholder="siparis@tedarikci.com" autoComplete="off" disabled={testEnvironment || addSenderMutation.isPending} data-testid="input-mail-order-sender" /></label>
           <Button type="button" className="h-9 text-xs" disabled={testEnvironment || !isEmail(sender) || addSenderMutation.isPending || authorizedSenders.some((item) => item.email.toLowerCase() === sender.trim().toLowerCase())} onClick={addAuthorizedSender} data-testid="button-authorize-mail-sender">{addSenderMutation.isPending ? 'Ekleniyor…' : 'Yetki ver'}</Button>
         </div>
         {authorizedSenders.length ? <ul className="divide-y divide-border rounded-md border border-border" data-testid="authorized-mail-senders">{authorizedSenders.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid={`authorized-mail-sender-${item.id}`}><div><p className="text-xs font-semibold">{item.email}</p><p className="mt-1 text-[10px] text-muted-foreground">Yetki tarihi: {new Date(item.authorizedAt).toLocaleString('tr-TR')}</p></div><Button type="button" variant="outline" className="h-8 text-xs" disabled={testEnvironment || deleteSenderMutation.isPending} onClick={() => void removeAuthorizedSender(item)} data-testid={`button-revoke-mail-sender-${item.id}`}>Yetkiyi kaldır</Button></li>)}</ul> : <p role="status" className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground" data-testid="empty-authorized-mail-senders">Henüz yetki verilmiş sipariş göndereni yok.</p>}
         {senderError ? <p role="alert" className="text-[10px] text-red-700">{senderError}</p> : feedback ? <p role="status" className="text-[10px] text-emerald-700">{feedback}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
            <div><p className="text-xs font-semibold">Yeni sipariş e-postalarını izle</p><p className="mt-1 text-[10px] text-muted-foreground">Gelen kutusu yaklaşık her {settings.data?.pollIntervalMinutes ?? 10} dakikada kontrol edilir; her e-posta yalnızca bir kez işlenir.</p></div>
            <Switch checked={mailEnabled} disabled={unavailable || authorizedSenders.length === 0 || mutation.isPending} onCheckedChange={toggleMail} data-testid="switch-mail-inbox-enabled" aria-label="Sipariş e-posta takibini etkinleştir" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
           {mutation.error ? <p role="alert" className="text-[10px] text-red-700">{mutation.error.message}</p> : null}
        </div>
      </div>
    </Panel>
    <Panel>
      <div className="border-b border-border p-4"><p className="text-xs font-semibold">Desteklenen e-posta biçimi</p><p className="mt-1 text-[10px] text-muted-foreground">E-posta gövdesi JSON veya aşağıdaki Türkçe/İngilizce alan adlarıyla düz metin olmalıdır. Ürün adı veya kodu stok kartıyla birebir eşleşmelidir.</p></div>
      <pre className="overflow-x-auto p-4 text-[11px] leading-5 text-slate-700">Şube: Şube kodu veya adı{'\n'}Müşteri: Örnek Müşteri{'\n'}Ürün: Ürün Kodu veya Kart Adı{'\n'}Miktar: 100{'\n'}Termin: 2026-10-20</pre>
      <p className="border-t border-border px-4 py-3 text-[10px] leading-5 text-muted-foreground">Eksik alan veya eşleşmeyen stok kartı varsa kayıt inceleme durumuna alınır; hatalı ürün için iş emri açılmaz.</p>
    </Panel>
    <Panel>
      <div className="border-b border-border p-4"><p className="text-xs font-semibold">Son e-posta sonuçları</p><p className="mt-1 text-[10px] text-muted-foreground">Sipariş oluşturulan ve inceleme bekleyen son 10 e-posta.</p></div>
      {imports.isLoading ? <p className="p-4 text-xs text-muted-foreground">Yükleniyor…</p> : imports.isError ? <p role="alert" className="p-4 text-xs text-red-700">E-posta sonuçları yüklenemedi.</p> : imports.data?.length ? <ul className="divide-y divide-border">{imports.data.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-4" data-testid={`mail-import-${item.id}`}><div><p className="text-xs font-semibold">{item.subject || '(Konu yok)'}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.senderEmail} · {new Date(item.receivedAt).toLocaleString('tr-TR')}</p>{item.issue ? <p className="mt-1 text-[10px] text-amber-800">{item.issue}</p> : null}</div><span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${item.status === 'work_order_created' ? 'bg-emerald-50 text-emerald-800' : item.status === 'needs_review' || item.status === 'invalid' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{item.status === 'work_order_created' ? 'İş emri açıldı' : item.status === 'needs_review' ? 'İnceleme gerekli' : item.status === 'invalid' ? 'Biçim okunamadı' : 'Sipariş oluşturuldu'}</span></li>)}</ul> : <p className="p-4 text-xs text-muted-foreground">Henüz işlenen bir sipariş e-postası yok.</p>}
    </Panel>
  </div>;
}

export function AutopilotSettingsPanel() {
  const settings = useGetMailIntegrationSettings();
  const { connection, testEnvironment } = useMailboxConnection();
  const { mutation, save } = useMailSettingsSave();
  const client = useQueryClient();
  const [pollIntervalValue, setPollIntervalValue] = useState('10');
  const [pollIntervalFeedback, setPollIntervalFeedback] = useState('');
  useEffect(() => {
    setPollIntervalValue(String(settings.data?.pollIntervalMinutes ?? 10));
  }, [settings.data?.pollIntervalMinutes]);
  const pollIntervalMinutes = Number(pollIntervalValue);
  const pollIntervalValid =
    Number.isInteger(pollIntervalMinutes) &&
    pollIntervalMinutes >= 10 &&
    pollIntervalMinutes <= 60;
  const savePollInterval = () => {
    setPollIntervalFeedback('');
    mutation.mutate(
      { data: { pollIntervalMinutes } },
      {
        onSuccess: async () => {
          await client.invalidateQueries({
            queryKey: getGetMailIntegrationSettingsQueryKey(),
          });
          setPollIntervalFeedback('Kontrol aralığı kaydedildi.');
        },
      },
    );
  };
  const enabled = !testEnvironment && (settings.data?.autopilotEnabled ?? false);
  const ready = Boolean(!testEnvironment && settings.data?.mailEnabled && settings.data?.senderEmail && connection.data?.connected);

  return <div className="max-w-3xl space-y-4">
         <div><p className="eyebrow">Akıllı üretim akışı</p><h1 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">Sipariş geldiğinde, üretim hazır olsun.</h1><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Gmail veya IMAP gelen kutusundan alınan doğrulanmış siparişleri iş emrine dönüştürün. Operatör ataması size bırakılır.</p></div>
    <Panel className="border-l-2 border-l-emerald-500">
      <div className="flex flex-wrap items-start justify-between gap-4 p-4">
        <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-emerald-700">Sipariş / iş emri senkronizasyonu</p><h2 className="mt-1 text-sm font-bold">Otomatik iş emri oluştur</h2><p className="mt-1 max-w-xl text-[10px] leading-5 text-muted-foreground">Yeni ve eşleşen bir Gmail veya IMAP siparişinde sipariş ile iş emri tek işlemde oluşturulur. İş emri operatör atanmadan açılır; atamayı siz yaparsınız.</p></div>
        <Switch checked={enabled} disabled={!ready || mutation.isPending} onCheckedChange={(autopilotEnabled) => save({ autopilotEnabled })} data-testid="switch-autopilot-work-orders" aria-label="Otopilot otomatik iş emri oluşturmayı aç" />
      </div>
      <div className="mx-4 mb-4 flex flex-wrap items-end gap-3 rounded-md border border-border bg-white p-3">
        <label className="block w-full max-w-xs">
          <span className="control-label">Sipariş kutusu kontrol aralığı (dakika)</span>
          <Input
            type="number"
            min={10}
            max={60}
            step={1}
            value={pollIntervalValue}
            onChange={(event) => {
              setPollIntervalValue(event.target.value);
              setPollIntervalFeedback('');
            }}
            disabled={testEnvironment || settings.isLoading || mutation.isPending}
            data-testid="input-order-mail-poll-interval"
            aria-label="Sipariş e-postası kontrol aralığı dakika"
          />
        </label>
        <Button
          type="button"
          className="h-9 text-xs"
          onClick={savePollInterval}
          disabled={
            testEnvironment ||
            settings.isLoading ||
            mutation.isPending ||
            !pollIntervalValid ||
            pollIntervalMinutes === (settings.data?.pollIntervalMinutes ?? 10)
          }
          data-testid="button-save-order-mail-poll-interval"
        >
          {mutation.isPending ? 'Kaydediliyor…' : 'Aralığı kaydet'}
        </Button>
        <p className="w-full text-[10px] leading-4 text-muted-foreground">10–60 dakika arasında seçin. Gelen kutusu bu ayara göre kontrol edilir; aralık canlı sunucuda uygulanır.</p>
        {pollIntervalFeedback ? <p role="status" className="w-full text-[10px] text-emerald-700">{pollIntervalFeedback}</p> : null}
        {pollIntervalValue !== '' && !pollIntervalValid ? <p role="alert" className="w-full text-[10px] text-red-700">10 ile 60 arasında tam dakika girin.</p> : null}
      </div>
       <div className="mx-4 mb-4 grid gap-2 rounded-md bg-slate-50 p-3 text-[10px] text-muted-foreground sm:grid-cols-3"><span><b className="block text-[9px] text-sky-700">01</b>Gelen sipariş e-postası doğrulanır</span><span><b className="block text-[9px] text-sky-700">02</b>Stok kartı eşleşirse iş emri açılır</span><span><b className="block text-[9px] text-sky-700">03</b>Operatörü siz atarsınız</span></div>
      <div className="border-t border-border px-4 py-3">
        {testEnvironment ? <p className="text-[10px] text-amber-800">Test ortamında Gmail ve otomatik sipariş işleme kapalıdır. Test siparişlerini uygulamadaki örnek kayıtlarla deneyin.</p> : !ready ? <p className="text-[10px] text-amber-800">Önce Entegrasyon → Mail bölümünde Gmail bağlantısını ve sipariş gönderen adresini etkinleştirin.</p> : <p className="text-[10px] text-emerald-800">{enabled ? 'Otopilot açık.' : 'Gmail sipariş akışı hazır; Otopilot kapalı.'} Eşleşmeyen ürünlerde iş emri oluşturulmaz ve kayıt incelemeye alınır.</p>}
        {mutation.error ? <p role="alert" className="mt-2 text-[10px] text-red-700">{mutation.error.message}</p> : null}
      </div>
    </Panel>
    <p className="rounded-md border border-sky-200 bg-sky-50 p-3 text-[10px] leading-5 text-sky-900">Otomatik oluşturulan iş emirlerinde operatör boş bırakılır. İş emrini açtıktan sonra operatörü düzenleme penceresinden seçebilirsiniz.</p>
  </div>;
}
