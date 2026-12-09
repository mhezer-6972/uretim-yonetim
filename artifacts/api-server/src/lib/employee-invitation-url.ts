type HeaderValue = string | string[] | undefined;

type RequestUrlContext = {
  headers: {
    host?: HeaderValue;
    "x-forwarded-host"?: HeaderValue;
    "x-forwarded-proto"?: HeaderValue;
  };
  protocol: string;
};

function firstHeaderValue(value: HeaderValue): string | undefined {
  const first = (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();
  return first || undefined;
}

export function buildEmployeeInvitationRedirectUrl(
  invitationId: string,
  request: RequestUrlContext,
): string {
  const forwardedHost = firstHeaderValue(request.headers["x-forwarded-host"]);
  const host = forwardedHost ?? firstHeaderValue(request.headers.host);
  if (!host) throw new Error("Cannot build invitation redirect without a request host.");

  const protocol = (
    firstHeaderValue(request.headers["x-forwarded-proto"]) ??
    (forwardedHost ? "https" : request.protocol)
  ).replace(/:$/, "").toLowerCase();
  if (protocol !== "http" && protocol !== "https") {
    throw new Error("Cannot build invitation redirect with an unsupported protocol.");
  }

  const origin = new URL(`${protocol}://${host}`);
  if (
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    throw new Error("Cannot build invitation redirect from an invalid request host.");
  }

  const redirectUrl = new URL("/sign-up", origin.origin);
  redirectUrl.searchParams.set("employee_invitation_id", invitationId);
  return redirectUrl.toString();
}
