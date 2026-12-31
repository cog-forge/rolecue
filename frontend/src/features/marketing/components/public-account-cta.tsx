"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { workspaceHome } from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";
import { routes } from "@/config/routes";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

export function resolvePublicWorkspaceHref(role: unknown): string {
  if (role === "admin" || role === "recruiter" || role === "candidate") {
    return workspaceHome(role as ProductRole);
  }
  return routes.dashboard;
}

export function PublicHeaderAccountButton({
  className,
}: {
  className?: string;
}) {
  const t = useTranslations("public.header");
  const { data: session, isPending } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const href = signedIn
    ? resolvePublicWorkspaceHref(
        (session?.user as { role?: unknown } | undefined)?.role,
      )
    : routes.login;
  const label = signedIn ? t("openWorkspace") : t("signIn");

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-10 cursor-pointer items-center rounded-full bg-(--rolecue-ink) px-4 py-2 text-sm font-semibold text-white no-underline transition-colors duration-(--duration-quick) hover:bg-[#2a3f68] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(color:--ring) motion-reduce:transition-none",
        className,
      )}
    >
      <span className={isPending ? "invisible" : undefined}>{label}</span>
    </Link>
  );
}

export function PricingAccountCta({ guestLabel }: { guestLabel: string }) {
  const t = useTranslations("public.header");
  const { data: session, isPending } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const href = signedIn
    ? resolvePublicWorkspaceHref(
        (session?.user as { role?: unknown } | undefined)?.role,
      )
    : routes.login;
  const label = signedIn ? t("openWorkspace") : guestLabel;

  return (
    <Link
      href={href}
      className="group inline-flex min-h-12 max-w-full cursor-pointer items-center gap-3 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors duration-(--duration-quick) hover:bg-primary/90 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(color:--ring) motion-reduce:transition-none"
    >
      <span className={isPending ? "invisible" : undefined}>{label}</span>{" "}
      <ArrowRight
        aria-hidden="true"
        className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
      />
    </Link>
  );
}
