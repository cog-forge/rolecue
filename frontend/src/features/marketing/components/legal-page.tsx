import { getTranslations } from "next-intl/server";
import { getSupportEmail } from "@/config/env";
import { LegalContent, type LegalKind } from "./legal-content";
import { PublicPageShell } from "./public-page-shell";

export async function legalMetadata(kind: LegalKind) {
  const t = await getTranslations("public.pages");
  return { title: t(kind), description: t(`${kind}Intro`) };
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  return (
    <PublicPageShell activeKind={kind}>
      <LegalContent kind={kind} supportEmail={getSupportEmail()} />
    </PublicPageShell>
  );
}
