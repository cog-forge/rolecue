import { useTranslations } from "next-intl";
import * as React from "react";
import { Cue, type CueMood } from "@/components/cue/cue";
import { LanguageSwitcher } from "@/components/layout/language-switcher";

const moods = {
  login: "hello",
  register: "cheer",
  recover: "think",
  verify: "wow",
} as const satisfies Record<string, CueMood>;

export interface LoginViewProps {
  children?: React.ReactNode;
  /** Which step this is: Cue greets, helps or waits accordingly. */
  scene?: keyof typeof moods;
}

export function LoginView({ children, scene = "login" }: LoginViewProps) {
  const t = useTranslations("auth.login");
  const cue = useTranslations("auth.cue");
  return (
    <main className="group/auth min-h-screen bg-background text-foreground antialiased">
      <div className="flex min-h-screen">
        {/* Left column: Authentication surface */}
        <div className="flex min-h-screen w-full flex-col lg:w-1/2">
          <div className="flex justify-end px-4 pt-4 sm:px-8 sm:pt-6">
            <LanguageSwitcher />
          </div>
          <div className="mx-auto flex w-full max-w-140 flex-1 flex-col justify-center px-4 py-8 sm:px-12 sm:py-10 lg:px-16">
            <section
              aria-label={t("access")}
              className="relative mx-auto w-full max-w-100 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-(--duration-slow)"
            >
              {children}
            </section>
          </div>
        </div>

        <aside
          aria-hidden="true"
          className="relative hidden min-h-screen lg:block lg:w-1/2 p-3"
        >
          <div className="flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-3xl bg-hero px-12 text-center text-hero-foreground xl:px-20">
            <div className="grid w-64 *:col-start-1 *:row-start-1 xl:w-80">
              <Cue
                mood={moods[scene]}
                className="group-has-[input[type=password]:focus]/auth:invisible"
              />
              {/* Cue does not look while a password is typed. */}
              <Cue
                mood={moods[scene]}
                eyesShut
                className="invisible group-has-[input[type=password]:focus]/auth:visible"
              />
            </div>
            <p className="mt-8 max-w-[11ch] font-heading text-5xl leading-[1.12] font-extrabold text-balance xl:text-6xl xl:leading-[1.12]">
              {cue(`title.${scene}`)}
            </p>
            <p className="mt-4 max-w-sm text-lg leading-relaxed text-hero-muted">
              {cue(`text.${scene}`)}
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}
