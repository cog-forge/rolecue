"use client";

import { onlyFields } from "@/lib/forms/server-field-errors";
import { useFormServerErrors } from "@/lib/forms/use-server-field-errors";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createAvatarMetadataSchema,
  type AvatarMetadata,
} from "../schemas/avatar-schema";

const detailsServerFields = onlyFields("name");
export function AvatarDetailsForm({
  disabled,
  onStart,
  initialValues,
  serverError,
}: {
  disabled: boolean;
  onStart: (metadata: AvatarMetadata) => Promise<void>;
  initialValues?: AvatarMetadata;
  // A save the API refused for the name; its message shows under the field.
  serverError?: unknown;
}) {
  const t = useTranslations("candidate.avatarStudio.details");
  const v = useTranslations("candidate.avatars.validation");
  const schema = useMemo(() => createAvatarMetadataSchema(v), [v]);
  const {
    register,
    setError,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AvatarMetadata>({
    resolver: zodResolver(schema),
    defaultValues: initialValues ?? { name: "" },
  });
  useFormServerErrors(setError, serverError, detailsServerFields);
  return (
    <form
      aria-label={t("label")}
      className="space-y-6"
      noValidate
      onSubmit={handleSubmit(onStart)}
    >
      <h2 className="text-2xl font-bold">{t("title")}</h2>
      <div className="space-y-2">
        <label htmlFor="avatar-name" className="text-sm font-medium">
          {t("nameLabel")}
        </label>
        <Input
          id="avatar-name"
          className="h-11"
          placeholder={t("namePlaceholder")}
          autoComplete="off"
          {...register("name")}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? "avatar-name-error" : undefined}
          disabled={disabled || isSubmitting}
        />
        {errors.name && (
          <p
            id="avatar-name-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.name.message}
          </p>
        )}
      </div>
      <Button
        className="group min-h-12 w-full justify-between px-4 sm:w-auto sm:min-w-64"
        type="submit"
        disabled={disabled || isSubmitting}
        aria-busy={isSubmitting}
      >
        {isSubmitting ? t("checking") : t("open")}
        {isSubmitting ? (
          <LoaderCircle
            aria-hidden
            className="size-4 animate-spin motion-reduce:animate-none"
          />
        ) : (
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform duration-(--duration-fast) group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none"
          />
        )}
      </Button>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t("footnote")}
      </p>
    </form>
  );
}
