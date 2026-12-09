import { useState } from "react";
import { useAuth } from "@clerk/react";
import { Button } from "@/components/ui/button";
import { selectedDatabaseEnvironment, switchDatabaseEnvironment } from "@/lib/database-environment";

// Kept outside the membership gate: an unavailable test membership/connection
// must never prevent someone returning to their normal live workspace.
export function DatabaseEnvironmentRecovery() {
  const { isSignedIn } = useAuth();
  const [error, setError] = useState("");
  if (!isSignedIn || selectedDatabaseEnvironment() !== "test" || import.meta.env.DEV) return null;
  return <div className="flex flex-wrap items-center justify-center gap-3 border-b border-amber-300 bg-amber-50 p-2 text-xs text-amber-950" role="status">
    <span>Test ortamındasınız. Canlı siparişler bu ortamda gösterilmez.</span>
    <Button size="sm" variant="outline" data-testid="button-return-live" onClick={() => {
      try { switchDatabaseEnvironment("live"); } catch (cause) { setError(cause instanceof Error ? cause.message : "Geçiş yapılamadı."); }
    }}>Canlıya dön</Button>
    {error ? <span role="alert">{error}</span> : null}
  </div>;
}
