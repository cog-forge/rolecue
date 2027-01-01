import { z } from "zod";

export const profileEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.uuid(),
    full_name: z.string(),
    email: z.email(),
    image: z.string().nullable(),
    role: z.enum(["candidate", "recruiter", "admin"]),
    email_verified: z.boolean(),
    company_name: z.string().nullable(),
    company_website: z.string().nullable(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  }),
});
export type Profile = z.infer<typeof profileEnvelopeSchema>["data"];
export type ProfileValues = {
  full_name: string;
  company_name: string;
  company_website: string;
};
export type ProfilePatch = Partial<{
  full_name: string;
  image: string | null;
  photo_upload_id: string;
  company_name: string | null;
  company_website: string | null;
}>;

export function profileValues(profile: Profile): ProfileValues {
  return {
    full_name: profile.full_name,
    company_name: profile.company_name ?? "",
    company_website: profile.company_website ?? "",
  };
}

const length = (value: string) => Array.from(value).length;
export function normalizeHttpsProfileUrlInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed || /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, "")}`;
}

export function isHttpsProfileUrl(value: string) {
  if (length(value) > 2048) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      // A website ends in a top-level domain: "https://." is not one.
      /^[^.\s]+(\.[^.\s]+)*\.(\p{L}{2,}|xn--[a-z0-9-]+)\.?$/iu.test(
        url.hostname,
      ) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function createProfileFormSchema(
  profile: Profile,
  messages?: {
    name: string;
    companyLength: string;
    nameLetters?: string;
    companyLetters?: string;
    website: string;
  },
) {
  return z
    .object({
      full_name: z.string(),
      company_name: z.string(),
      company_website: z.string(),
    })
    .superRefine((values, ctx) => {
      // The server asks for two characters with a letter among them.
      const name = values.full_name.trim();
      if (name && (length(name) < 2 || !/\p{L}/u.test(name)))
        ctx.addIssue({
          code: "custom",
          path: ["full_name"],
          message:
            messages?.nameLetters ??
            "A name needs at least 2 characters, with a letter.",
        });
      if (!name || length(name) > 100)
        ctx.addIssue({
          code: "custom",
          path: ["full_name"],
          message:
            messages?.name ??
            "Enter a display name between 1 and 100 characters.",
        });
      if (profile.role !== "recruiter") return;
      const company = values.company_name.trim();
      if (
        company &&
        values.company_name !== (profile.company_name ?? "") &&
        (length(company) < 2 || !/\p{L}/u.test(company))
      )
        ctx.addIssue({
          code: "custom",
          path: ["company_name"],
          message:
            messages?.companyLetters ??
            "A company name needs at least 2 characters, with a letter.",
        });
      if (length(company) > 200)
        ctx.addIssue({
          code: "custom",
          path: ["company_name"],
          message:
            messages?.companyLength ??
            "Company name must be 200 characters or fewer.",
        });
      if (
        values.company_website !== (profile.company_website ?? "") &&
        values.company_website.trim() &&
        !isHttpsProfileUrl(values.company_website.trim())
      )
        ctx.addIssue({
          code: "custom",
          path: ["company_website"],
          message:
            messages?.website ??
            "Use an HTTPS website URL without credentials, up to 2048 characters.",
        });
    });
}

export function profilePatch(
  values: ProfileValues,
  profile: Profile,
): ProfilePatch {
  const current = profileValues(profile);
  const patch: ProfilePatch = {};
  if (values.full_name !== current.full_name)
    patch.full_name = values.full_name.trim();
  if (profile.role === "recruiter") {
    if (values.company_name !== current.company_name)
      patch.company_name = values.company_name.trim() || null;
    if (values.company_website !== current.company_website)
      patch.company_website = values.company_website.trim() || null;
  }
  return patch;
}
