"use client";

import { useTranslations } from "next-intl";
import { NotFoundView } from "@/components/ui/not-found-view";
import { useNavigationLabels } from "@/components/layout/navigation-labels";
import {
  getWorkspaceNavigationItems,
  workspaceHome,
} from "@/config/navigation";
import { useSessionUser } from "@/features/auth/components/session-gate";

export default function WorkspaceNotFound() {
  const t = useTranslations("common.notFound");
  const nav = useNavigationLabels();
  const user = useSessionUser();
  const home = workspaceHome(user.role);
  const pages = getWorkspaceNavigationItems(user.role).map((item) => ({
    label: nav.item(item.label),
    href: item.href,
  }));
  return (
    <NotFoundView
      embedded
      description={t("workspaceDescription")}
      linksHeading={t("workspaceLinks")}
      primaryAction={{ label: t("workspaceHome"), href: home }}
      pages={pages}
    />
  );
}
