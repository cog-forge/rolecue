import { routes, workspacePathPrefixes } from "@/config/routes";

const defaultHomes = new Set<string>([
  routes.dashboard,
  routes.recruiter.dashboard,
  routes.admin.dashboard,
]);

function isAllowedWorkspacePath(pathname: string) {
  return workspacePathPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// Only the account-security screen may request the security reauthentication notice.
export function securityReturnTo(value: unknown) {
  return value === routes.settings ? routes.settings : undefined;
}

// Accept safe internal workspace deep links (path + query) and reject external or protocol-relative URLs.
export function workspaceReturnTo(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined;
  if (trimmed.includes("\\") || /[\u0000-\u001f]/.test(trimmed)) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "http://rolecue.local");
  } catch {
    return undefined;
  }
  if (parsed.origin !== "http://rolecue.local") return undefined;
  if (!isAllowedWorkspacePath(parsed.pathname)) return undefined;
  parsed.searchParams.delete("auth");
  return `${parsed.pathname}${parsed.search}`;
}

export function isDefaultWorkspaceHome(target: string) {
  return defaultHomes.has(target);
}

export function sessionExpiredHref(pathname: string, search = "") {
  const candidate = workspaceReturnTo(`${pathname}${search}`);
  if (!candidate || defaultHomes.has(candidate)) {
    return `${routes.login}?session=ended`;
  }
  return `${routes.login}?session=ended&returnTo=${encodeURIComponent(candidate)}`;
}

export function signedInDestination(role: unknown, returnTo?: string) {
  const home =
    role === "admin"
      ? routes.admin.dashboard
      : role === "recruiter"
        ? routes.recruiter.dashboard
        : routes.dashboard;
  const target = workspaceReturnTo(returnTo) ?? home;
  const separator = target.includes("?") ? "&" : "?";
  return `${target}${separator}auth=signed-in`;
}

// Sign-in link that resumes the target workspace flow after reauthentication.
export function reauthenticationHref(returnTo?: string) {
  const destination = workspaceReturnTo(returnTo);
  return destination
    ? `${routes.login}?returnTo=${encodeURIComponent(destination)}`
    : routes.login;
}

export function challengeDestination(returnTo?: string) {
  const destination = workspaceReturnTo(returnTo);
  return destination
    ? `${routes.twoFactor}?returnTo=${encodeURIComponent(destination)}`
    : routes.twoFactor;
}
