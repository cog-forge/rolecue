"use client";
import { onlyFields } from "@/lib/forms/server-field-errors";
import { useFormServerErrors } from "@/lib/forms/use-server-field-errors";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  Building2,
  CircleAlert,
  Globe2,
  LoaderCircle,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfilePhotoUpload } from "@/features/profile/api/profile";
import {
  ProfilePhotoField,
  type ProfilePhotoDraft,
} from "@/features/profile/components/profile-photo-field";
import {
  profileValues,
  profilePatch,
  type Profile,
  type ProfileValues,
  type ProfilePatch,
  normalizeHttpsProfileUrlInput,
} from "@/features/profile/schemas/profile-schema";
import { createOnboardingSchema } from "../schemas/onboarding-schema";
import { WebsitePreview } from "./website-preview";

// Fields an onboarding save can refuse that this form shows, under the same names.
const onboardingServerFields = onlyFields(
  "full_name",
  "company_name",
  "company_website",
);
export function OnboardingForm({
  profile,
  saving,
  error,
  serverError,
  onSave,
}: {
  profile: Profile;
  saving: boolean;
  error: string | null;
  // The failed save, so the fields it names show their message under the field.
  serverError?: unknown;
  onSave: (patch: ProfilePatch, photo?: ProfilePhotoUpload) => Promise<void>;
}) {
  const t = useTranslations("auth.onboarding");
  const [photo, setPhoto] = useState<ProfilePhotoDraft>(undefined);
  const [progress, setProgress] = useState<number | null>(null);
  const values = profileValues(profile);
  if (
    ["new user", "new candidate", "new recruiter"].includes(
      values.full_name.trim().toLowerCase(),
    )
  )
    values.full_name = "";
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(
      createOnboardingSchema(profile, {
        name: t("nameValidation"),
        companyLength: t("companyLength"),
        website: t("websiteValidation"),
        companyRequired: t("companyRequired"),
        websiteRequired: t("websiteRequired"),
        companyWebsiteInvalid: t("companyWebsiteInvalid"),
      }),
    ),
    defaultValues: values,
    mode: "onBlur",
  });
  const serverFieldsShown = useFormServerErrors(
    setError,
    serverError,
    onboardingServerFields,
  );
  const [name, website] = useWatch({
    control,
    name: ["full_name", "company_website"],
  });
  const busy = saving || isSubmitting;
  const recruiter = profile.role === "recruiter";
  const fields = [
    {
      key: "full_name" as const,
      label: t("displayName"),
      type: "text",
      placeholder: t("displayPlaceholder"),
      Icon: UserRound,
    },
    ...(recruiter
      ? [
          {
            key: "company_name" as const,
            label: t("companyName"),
            type: "text",
            placeholder: t("companyPlaceholder"),
            Icon: Building2,
          },
          {
            key: "company_website" as const,
            label: t("companyWebsite"),
            type: "url",
            placeholder: "your-company.com",
            Icon: Globe2,
          },
        ]
      : []),
  ];
  return (
    <form
      noValidate
      aria-label={t("form")}
      onSubmit={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        void handleSubmit(async (v) => {
          const patch: ProfilePatch = {
            ...profilePatch(v, profile),
            full_name: v.full_name.trim(),
          };
          if (recruiter) {
            patch.company_name = v.company_name.trim();
            patch.company_website = normalizeHttpsProfileUrlInput(
              v.company_website,
            );
          }
          if (photo === null) patch.image = null;
          if (!photo) {
            await onSave(patch);
            return;
          }
          try {
            await onSave(patch, { file: photo.file, onProgress: setProgress });
          } finally {
            setProgress(null);
          }
        })(event);
      }}
      className="space-y-5"
    >
      <ProfilePhotoField
        userId={profile.id}
        name={name || profile.full_name}
        image={profile.image}
        draft={photo}
        onChange={setPhoto}
        disabled={busy}
        progress={progress}
        showCurrent
        description={
          photo || (photo !== null && profile.image)
            ? t("photoReady")
            : t("peekReady")
        }
      />
      <div className={recruiter ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}>
        {fields.map((field) => {
          const registration = register(field.key);
          return (
            <div
              className={
                field.key === "company_website"
                  ? "space-y-2 sm:col-span-2"
                  : "space-y-2"
              }
              key={field.key}
            >
              <label
                htmlFor={field.key}
                className="text-sm font-medium text-foreground"
              >
                {field.label}
              </label>
              <div className="relative">
                <field.Icon
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id={field.key}
                  {...registration}
                  type={field.type}
                  placeholder={field.placeholder}
                  required
                  disabled={busy}
                  onBlur={(event) => {
                    if (field.key === "company_website") {
                      const normalized = normalizeHttpsProfileUrlInput(
                        event.currentTarget.value,
                      );
                      if (normalized !== event.currentTarget.value)
                        setValue("company_website", normalized, {
                          shouldDirty: true,
                          shouldTouch: true,
                          shouldValidate: true,
                        });
                    }
                    void registration.onBlur(event);
                  }}
                  aria-invalid={!!errors[field.key]}
                  aria-describedby={
                    errors[field.key]
                      ? `${field.key}-error`
                      : field.key === "company_website"
                        ? "website-hint"
                        : undefined
                  }
                  className="h-11 rounded-xl bg-background pl-10 shadow-none dark:bg-background"
                  autoComplete={
                    field.key === "full_name"
                      ? "name"
                      : field.key === "company_name"
                        ? "organization"
                        : "url"
                  }
                />
              </div>
              {field.key === "company_website" && (
                <p id="website-hint" className="text-xs text-muted-foreground">
                  {t("websiteHint")}
                </p>
              )}
              {errors[field.key] && (
                <p
                  role="alert"
                  id={`${field.key}-error`}
                  className="text-xs text-destructive"
                >
                  {errors[field.key]?.message}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {recruiter && <WebsitePreview website={website} />}
      {error && !serverFieldsShown && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <div className="space-y-3 pt-1">
        <Button
          type="submit"
          size="lg"
          disabled={busy}
          aria-busy={busy}
          className="h-11 w-full rounded-xl text-sm font-semibold"
        >
          {busy && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
          {busy ? t("saving") : t("open")}
          {!busy && <ArrowRight className="ml-1 size-4" aria-hidden="true" />}
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          {t("later")}
        </p>
      </div>
    </form>
  );
}
