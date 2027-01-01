import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { LoginView } from "@/features/auth/components/login-view";
import { LoginForm } from "@/features/auth/components/login-form";
import { workspaceReturnTo } from "@/features/auth/utils/auth-navigation";
import { enabledSocialProviders } from "@/features/auth/utils/social-providers";
import { SESSION_MEMORY_COOKIE } from "@/features/auth/utils/session-memory";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.login");
  return { title: t("metadataTitle"), description: t("metadataDescription") };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { oauth, error, session, returnTo, verification } = await searchParams;
  // The URL alone is not proof: a shared or typed link must not tell a guest a session ended.
  const hadSession = (await cookies()).has(SESSION_MEMORY_COOKIE);
  return (
    <LoginView>
      <LoginForm
        oauthFailed={oauth === "failed"}
        oauthError={typeof error === "string" ? error : undefined}
        verificationFailed={verification === "failed"}
        sessionEnded={session === "ended" && hadSession}
        guest={!hadSession}
        returnTo={workspaceReturnTo(returnTo)}
        enabledProviders={enabledSocialProviders(
          process.env.AUTH_SOCIAL_PROVIDERS,
        )}
      />
    </LoginView>
  );
}
