"use client";

import { onlyFields } from "@/lib/forms/server-field-errors";
import { useFormServerErrors } from "@/lib/forms/use-server-field-errors";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Building2,
  Check,
  CircleAlert,
  LoaderCircle,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfilePhotoUpload } from "../api/profile";
import {
  ProfilePhotoField,
  type ProfilePhotoDraft,
} from "./profile-photo-field";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  createProfileFormSchema,
  normalizeHttpsProfileUrlInput,
  profilePatch,
  profileValues,
  type Profile,
  type ProfilePatch,
  type ProfileValues,
} from "../schemas/profile-schema";

function ProfileField({
  id,
  label,
  hint,
  error,
  registration,
  disabled,
  type = "text",
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  registration: UseFormRegisterReturn;
  disabled: boolean;
  type?: string;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        type={type}
        disabled={disabled}
        className="h-11"
        aria-invalid={!!error}
        aria-describedby={
          [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        {...registration}
      />
      {hint && (
        <p
          id={`${id}-hint`}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

// Fields a profile save can refuse that this form shows, under the same names.
const profileServerFields = onlyFields(
  "full_name",
  "company_name",
  "company_website",
);
export function ProfileForm({
  profile,
  onSave,
  saving,
  error,
  serverError,
  saved,
  savedProfile,
}: {
  profile: Profile;
  onSave: (patch: ProfilePatch, photo?: ProfilePhotoUpload) => Promise<boolean>;
  saving: boolean;
  error: string | null;
  // The failed save, so the fields it names show their message under the field.
  serverError?: unknown;
  saved: boolean;
  savedProfile?: Profile;
}) {
  const t = useTranslations("common.profile");
  const schema = useMemo(
    () =>
      createProfileFormSchema(profile, {
        name: t("validation.name"),
        companyLength: t("validation.companyLength"),
        website: t("validation.website"),
      }),
    [profile, t],
  );
  const baseline = useRef(profile);
  const lastSaved = useRef<Profile | undefined>(undefined);
  const [photo, setPhoto] = useState<ProfilePhotoDraft>(undefined);
  const [progress, setProgress] = useState<number | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isDirty, isValid, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(schema),
    defaultValues: profileValues(profile),
    mode: "onChange",
  });
  const serverFieldsShown = useFormServerErrors(
    setError,
    serverError,
    profileServerFields,
  );
  const dirty = isDirty || photo !== undefined;
  const busy = saving || isSubmitting;
  const companyWebsiteRegistration = register("company_website");
  useEffect(() => {
    // New server data reconciles pristine forms; a dirty draft stays untouched.
    if (savedProfile && savedProfile !== lastSaved.current) {
      lastSaved.current = savedProfile;
      baseline.current = savedProfile;
      reset(profileValues(savedProfile));
    } else if (profile !== baseline.current && !dirty) {
      // Query structural sharing can clone a saved response. Updating only the
      // object identity must not schedule another reset over the next draft.
      const values = profileValues(profile);
      const changed =
        Object.keys(profilePatch(values, baseline.current)).length > 0;
      baseline.current = profile;
      if (changed) reset(values);
    }
  }, [profile, savedProfile, dirty, reset]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    void handleSubmit(async (values) => {
      const patch = profilePatch(values, baseline.current);
      if (photo === null) patch.image = null;
      if (!photo && !Object.keys(patch).length) {
        reset(profileValues(baseline.current));
        return;
      }
      try {
        if (
          await onSave(
            patch,
            photo ? { file: photo.file, onProgress: setProgress } : undefined,
          )
        )
          setPhoto(undefined);
      } finally {
        setProgress(null);
      }
    })(event);
  };
  return (
    <form
      aria-label={t("form.label")}
      noValidate
      onSubmit={submit}
      className="min-w-0 space-y-6"
    >
      <Card className="gap-5 py-6">
        <CardHeader className="px-6">
          <div className="mb-1 flex items-center gap-2 text-muted-foreground">
            <UserRound className="size-4" aria-hidden />
            <span className="text-xs font-semibold tracking-wider uppercase">
              {t("form.personal")}
            </span>
          </div>
          <CardTitle>
            <h2 className="text-lg font-semibold">{t("form.personalTitle")}</h2>
          </CardTitle>
          <CardDescription>{t("form.personalDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 px-6">
          <ProfileField
            id="profile-name"
            label={t("form.displayName")}
            registration={register("full_name")}
            disabled={busy}
            error={errors.full_name?.message}
          />
          <ProfilePhotoField
            userId={profile.id}
            name={profile.full_name}
            image={profile.image}
            draft={photo}
            onChange={setPhoto}
            disabled={busy}
            progress={progress}
          />
        </CardContent>
      </Card>
      {profile.role === "recruiter" && (
        <Card className="gap-5 py-6">
          <CardHeader className="px-6">
            <div className="mb-1 flex items-center gap-2 text-muted-foreground">
              <Building2 className="size-4" aria-hidden />
              <span className="text-xs font-semibold tracking-wider uppercase">
                {t("form.company")}
              </span>
            </div>
            <CardTitle>
              <h2 className="text-lg font-semibold">
                {t("form.companyTitle")}
              </h2>
            </CardTitle>
            <CardDescription>{t("form.companyDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 px-6">
            <ProfileField
              id="profile-company"
              label={t("form.companyName")}
              registration={register("company_name")}
              disabled={busy}
              error={errors.company_name?.message}
            />
            <ProfileField
              id="profile-website"
              label={t("form.companyWebsite")}
              type="url"
              hint={t("form.websiteHint")}
              registration={{
                ...companyWebsiteRegistration,
                onBlur: async (event) => {
                  const normalized = normalizeHttpsProfileUrlInput(
                    (event.target as HTMLInputElement).value,
                  );
                  if (normalized !== (event.target as HTMLInputElement).value)
                    setValue("company_website", normalized, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                  await companyWebsiteRegistration.onBlur(event);
                },
              }}
              disabled={busy}
              error={errors.company_website?.message}
            />
          </CardContent>
        </Card>
      )}
      {error && !serverFieldsShown && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <div className="flex flex-col gap-4 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p
          role="status"
          aria-live="polite"
          className="flex items-center gap-1.5 text-sm text-muted-foreground"
        >
          {!busy && !dirty && saved && (
            <Check
              aria-hidden
              className="size-4 shrink-0 text-(--rolecue-status-on-ink)"
            />
          )}
          {busy
            ? t("form.saving")
            : dirty
              ? t("form.unsaved")
              : saved
                ? t("form.saved")
                : t("form.idle")}
        </p>
        <div className="flex shrink-0 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => {
              baseline.current = profile;
              reset(profileValues(profile));
              setPhoto(undefined);
            }}
          >
            {t("form.discard")}
          </Button>
          <Button
            type="submit"
            disabled={!dirty || !isValid || busy}
            aria-busy={busy}
          >
            {busy && (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            )}
            {busy ? t("form.savingButton") : t("form.save")}
          </Button>
        </div>
      </div>
    </form>
  );
}
