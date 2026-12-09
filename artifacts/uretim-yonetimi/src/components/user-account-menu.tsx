import { useState, type FormEvent } from 'react';
import { useClerk, useUser } from '@clerk/react';
import { ChevronUp, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { Monogram } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { getClerkUserNameParts, updateClerkUserName } from '@/lib/clerk-user';

type Props = { collapsed: boolean; companyName: string; role: string };
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

const accountProfileAppearance = {
  elements: {
    rootBox: {
      width: 'min(960px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: 'calc(100dvh - 32px)',
    },
    modalContent: {
      width: 'min(960px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: 'calc(100dvh - 32px)',
    },
    cardBox: {
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      maxHeight: 'calc(100dvh - 32px)',
    },
    card: {
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      maxHeight: 'calc(100dvh - 32px)',
    },
    pageScrollBox: {
      minWidth: 0,
      maxWidth: '100%',
      maxHeight: 'calc(100dvh - 64px)',
      overflowY: 'auto',
    },
    profilePageContent: {
      minWidth: 0,
      maxWidth: '100%',
    },
    profileSectionHeader__emailAddresses: {
      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
    },
    profileSectionItemList__emailAddresses: {
      minWidth: 0,
      maxWidth: '100%',
    },
    profileSectionItem__emailAddresses: {
      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
    },
  },
};

export function UserAccountMenu({ collapsed, companyName, role }: Props) {
  const { user } = useUser();
  const { openUserProfile, signOut } = useClerk();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const names = getClerkUserNameParts(user);
  const email = user?.primaryEmailAddress?.emailAddress ?? '';
  const displayName = names.fullName || email || 'Kullanıcı';
  const initials = [names.firstName[0], names.lastName[0]].filter(Boolean).join('').toLocaleUpperCase('tr')
    || email[0]?.toLocaleUpperCase('tr') || '?';

  function showDetails() {
    setFirstName(names.firstName);
    setLastName(names.lastName);
    setError('');
    setSaved(false);
    setDialogOpen(true);
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || pending) return;
    setPending(true);
    setError('');
    setSaved(false);
    try {
      await updateClerkUserName(user, firstName, lastName);
      setSaved(true);
    } catch {
      setError('Bilgileriniz kaydedilemedi. Lütfen yeniden deneyin.');
    } finally {
      setPending(false);
    }
  }

  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={!user} aria-label="Kullanıcı menüsünü aç" className={`flex w-full items-center gap-3 rounded-lg bg-slate-800/60 p-2.5 text-left outline-none hover:bg-slate-700 focus-visible:ring-2 focus-visible:ring-sky-400 ${collapsed ? 'justify-center' : ''}`} data-testid="button-user-menu">
          {user?.hasImage ? <img src={user.imageUrl} alt="" className="size-8 shrink-0 rounded-full object-cover" /> : <Monogram name={initials} />}
          <div className={collapsed ? 'sr-only' : 'min-w-0 flex-1'}>
            <p className="truncate text-xs font-semibold text-white">{displayName}</p>
            <p className="truncate text-[11px] text-slate-400">{role} · {email || 'Kullanıcı hesabı'}</p>
          </div>
          {!collapsed ? <ChevronUp className="size-3.5 shrink-0 text-slate-400" /> : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-72 max-w-[calc(100vw-24px)]" data-testid="menu-user-account">
        <DropdownMenuLabel className="p-3">
          <p className="break-words text-sm font-semibold">{displayName}</p>
          <p className="mt-1 break-all text-xs font-normal text-muted-foreground">{email}</p>
          <p className="mt-2 text-xs font-normal text-muted-foreground">{companyName} · {role}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={showDetails} className="py-2.5" data-testid="menu-user-details"><UserRound /> Bilgilerim</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openUserProfile({
          appearance: accountProfileAppearance,
        })} className="py-2.5" data-testid="menu-user-security"><ShieldCheck /> Hesap ve güvenlik ayarları</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut({ redirectUrl: `${basePath}/` })} className="py-2.5 text-red-700 focus:text-red-700" data-testid="menu-user-sign-out"><LogOut /> Oturumu kapat</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={dialogOpen} onOpenChange={(next) => { if (!pending) setDialogOpen(next); }}>
      <DialogContent className="max-w-md" data-testid="dialog-user-details">
        <DialogHeader>
          <DialogTitle>Bilgilerim</DialogTitle>
          <DialogDescription>Kendi profil bilgilerinizi görüntüleyin ve düzenleyin.</DialogDescription>
        </DialogHeader>
        <form onSubmit={saveDetails} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label htmlFor="profile-first-name">Ad</Label><Input id="profile-first-name" autoComplete="given-name" maxLength={100} required value={firstName} disabled={pending} onChange={(event) => { setFirstName(event.target.value); setSaved(false); }} data-testid="input-profile-first-name" /></div>
            <div className="space-y-2"><Label htmlFor="profile-last-name">Soyad</Label><Input id="profile-last-name" autoComplete="family-name" maxLength={100} required value={lastName} disabled={pending} onChange={(event) => { setLastName(event.target.value); setSaved(false); }} data-testid="input-profile-last-name" /></div>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="text-xs text-muted-foreground">E-posta adresi</p><p className="mt-1 break-all">{email || '—'}</p>
            <p className="mt-3 text-xs text-muted-foreground">Çalışma alanı / Yetki</p><p className="mt-1">{companyName} · {role}</p>
            <p className="mt-3 text-xs text-muted-foreground">E-posta, fotoğraf ve şifre değişiklikleri için menüdeki “Hesap ve güvenlik ayarları” bölümünü kullanın. Çalışma alanı yetkisini yalnızca yöneticiniz değiştirebilir.</p>
          </div>
          {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
          {saved ? <p role="status" className="text-sm text-emerald-700" data-testid="status-profile-saved">Bilgileriniz kaydedildi.</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setDialogOpen(false)}>Kapat</Button>
            <Button type="submit" disabled={!user || pending || !firstName.trim() || !lastName.trim()} data-testid="button-profile-save">{pending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
