import { useState } from "react";
import { useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut } from "lucide-react";
import { useLocation } from "wouter";
import { Brand } from "@/components/brand";
import {
  getGetOrganizationContextQueryKey,
  useAcceptMembershipInvitation,
} from "@workspace/api-client-react";
import { getEmployeeInvitationErrorMessage } from "@/lib/employee-invitation-error";
import { employeeHomePath } from "@/lib/employee-menu-permissions";

export default function MembershipInvitationPage() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const acceptInvitation = useAcceptMembershipInvitation();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  const accept = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    try {
      const context = await acceptInvitation.mutateAsync({
        data: { invitationToken: token.trim() },
      });
      queryClient.setQueryData(getGetOrganizationContextQueryKey(), context);
      setLocation(context.isOwner ? "/dashboard" : employeeHomePath(context.employee));
    } catch (reason) {
      setError(getEmployeeInvitationErrorMessage(reason));
    }
  };

  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#F4F7FA] px-4 py-10 text-[#10233D]">
      <section
        className="w-full max-w-[460px] rounded-2xl border border-slate-200 bg-white p-6 shadow-xl md:p-8"
        data-testid="page-membership-invitation"
      >
        <div className="flex justify-center">
          <Brand />
        </div>
        <div className="mt-8 grid size-12 place-items-center rounded-xl bg-sky-50 text-[#087EAF]">
          <KeyRound className="size-6" />
        </div>
        <p className="mt-5 text-[10px] font-bold uppercase tracking-[.18em] text-[#087EAF]">
          ÜYELİĞİ TAMAMLA
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold tracking-tight">
          Davet anahtarını girin
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Bu hesap henüz bir çalışan kaydına bağlanmamış. Firma sahibinizin
          paylaştığı anahtarı girerek üyeliğinizi tamamlayın.
        </p>
        {user?.primaryEmailAddress?.emailAddress ? (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Giriş yapılan hesap:{" "}
            <strong className="break-all font-semibold text-[#10233D]">
              {user.primaryEmailAddress.emailAddress}
            </strong>
          </p>
        ) : null}

        <form className="mt-5 space-y-3" onSubmit={accept}>
          <label className="block text-xs font-semibold text-[#10233D]">
            Davet anahtarı
            <input
              required
              minLength={32}
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              className="mt-1.5 h-11 w-full rounded-md border border-slate-200 bg-[#F5F8FB] px-3 font-mono text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
              data-testid="input-membership-invitation-token"
            />
          </label>
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-800"
              data-testid="text-membership-invitation-error"
            >
              {error}
            </p>
          ) : null}
          <p className="text-xs leading-5 text-slate-500">
            Anahtar tek kullanımlıktır ve oluşturulduktan sonra 7 gün geçerlidir.
            Süresi dolduysa firma sahibinizden yeni anahtar isteyin. Daveti kabul
            etmek için Clerk hesabınızın doğrulanmış e-posta adresi, çalışan
            kaydınızdaki e-posta ile aynı olmalıdır.
          </p>
          <button
            type="submit"
            disabled={acceptInvitation.isPending}
            className="flex h-11 w-full items-center justify-center rounded-md bg-[#087EAF] text-sm font-semibold text-white hover:bg-[#076C95] disabled:cursor-wait disabled:opacity-50"
            data-testid="button-accept-membership-invitation"
          >
            {acceptInvitation.isPending ? "Üyelik bağlanıyor…" : "Davet anahtarını doğrula"}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void signOut({ redirectUrl: "/" })}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-[#10233D]"
          data-testid="button-sign-out-invitation"
        >
          <LogOut className="size-3.5" />
          Başka bir hesapla giriş yap
        </button>
      </section>
    </main>
  );
}
