import { useAuth } from "@clerk/react";
import {
  getGetOrganizationContextQueryKey,
  useGetOrganizationContext,
} from "@workspace/api-client-react";
import { shouldRetryOrganizationContext } from "@/lib/organization-context-recovery";

export function useSignedInOrganizationContext() {
  const { isLoaded, isSignedIn } = useAuth();

  return useGetOrganizationContext({
    query: {
      queryKey: getGetOrganizationContextQueryKey(),
      enabled: isLoaded && Boolean(isSignedIn),
      retry: shouldRetryOrganizationContext,
      retryDelay: (attempt) => Math.min(400 * 2 ** attempt, 1_600),
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  });
}
