"use client";

import { useTranslations } from "next-intl";
import { NotFoundView } from "@/components/ui/not-found-view";
import { routes } from "@/config/routes";
import { resolvePublicWorkspaceHref } from "@/features/marketing/components/public-account-cta";
import { authClient } from "@/lib/auth/client";

export default function NotFound() {
  const t = useTranslations("common.notFound");
  const { data: session } = authClient.useSession();
  // Someone signed in is sent back to their workspace: "Sign in" would read as if they had been signed out.
  return (
    <NotFoundView
      pages={
        session?.user
          ? [
              {
                label: t("workspaceHome"),
                href: resolvePublicWorkspaceHref(
                  (session.user as { role?: unknown }).role,
                ),
              },
              { label: t("jobs"), href: routes.jobs },
              { label: t("pricing"), href: routes.pricing },
            ]
          : undefined
      }
    />
  );
}
