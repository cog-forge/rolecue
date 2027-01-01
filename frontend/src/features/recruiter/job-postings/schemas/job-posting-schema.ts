import type { useTranslations } from "next-intl";
import { z } from "zod";
import {
  looksLikeInjection,
  requirementNameProblem,
  type RequirementNameProblem,
} from "./input-rules";
import {
  DEFAULT_SALARY_CURRENCY,
  salaryCurrencySchema,
} from "@/lib/salary/currency";

export { requirementNameProblem };

// Mirrors the Go KAN-80 Job Posting contract (snake_case).
export const postingStatuses = [
  "pending",
  "open",
  "intake_closed",
  "closed",
  "rejected",
] as const;
export const postingStatusSchema = z.enum(postingStatuses);
export type PostingStatus = z.infer<typeof postingStatusSchema>;

export const levels = ["intern", "junior", "mid", "senior", "lead"] as const;
// The five built-in levels, plus any level the recruiter added to their account (the server checks the name).
export const levelSchema = z.string().trim().min(1).max(40);
export type Level = z.infer<typeof levelSchema>;

export const requirementTargets = [
  "programming_language",
  "framework",
  "database",
  "tool",
  "technology",
  "other",
  "domain_knowledge",
] as const;
export const requirementTypes = ["required", "preferred"] as const;

export const requirementSchema = z.object({
  name: z.string(),
  target: z.enum(requirementTargets),
  type: z.enum(requirementTypes),
});
export type Requirement = z.infer<typeof requirementSchema>;
export type RequirementTarget = Requirement["target"];

const refSchema = z.object({ id: z.uuid(), name: z.string().nullable() });

export const postingSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: postingStatusSchema,
  reject_reason: z.string().nullable(),
  // The Job Posting Policy rules the active rejection cites.
  reject_rule_ids: z.array(z.string()).optional(),
  // The text read from the JD PDF (or the stored text of a posting created before PDF upload).
  raw_text: z.string(),
  // True when the JD is a PDF, opened through GET /job-postings/:id/document.
  has_document: z.boolean(),
  seniority_level: levelSchema,
  requirements: z.array(requirementSchema),
  refinement_note: z.string(),
  location: z.string().nullable(),
  employment_type: z.string().nullable(),
  salary_min: z.number().int().nullable(),
  salary_max: z.number().int().nullable(),
  salary_currency: salaryCurrencySchema,
  interview_duration: z.number().int().nullable(),
  interview_window_hours: z.number().int().default(24),
  // Weak core answers in a row that end a recruitment interview: null is the default run, -1 is off.
  early_stop_run: z.number().int().nullable().optional(),
  interview_slot: z.number().int().nullable(),
  required_avatar: refSchema.nullable(),
  required_voice: refSchema.nullable(),
  core_question_count: z.number().int().nonnegative(),
  target_question_count: z.number().int().min(1).max(100).nullable().optional(),
  // False while a pending posting is still being prepared and not yet in the Admin queue.
  review_submitted: z.boolean(),
  review_withdrawn_at: z.iso.datetime({ offset: true }).nullable().optional(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }).optional(),
  // Only in the response of a create or an edit, and only when a check found something. The save succeeded;
  // nothing is stored. A list with nothing in it may be missing or null.
  input_warnings: z
    .object({
      // Requirement names that do not look like a real skill.
      unrecognized_requirements: z.array(z.string()).nullish(),
      // Excerpts of the JD that look like contact details (rule JP-10). A warning only.
      contact_details: z.array(z.string()).nullish(),
    })
    .optional(),
});
export type JobPosting = z.infer<typeof postingSchema>;

// The warnings belong to one save; a posting kept in the cache or read later must not carry them.
export const withoutInputWarnings = (posting: JobPosting): JobPosting => ({
  ...posting,
  input_warnings: undefined,
});

// Names still flagged after a save: the earlier warnings whose requirement is still in the list (the server only
// checks names that are new, so it would not repeat them), plus what this save flagged.
export function mergeInputWarnings(
  previous: string[],
  flagged: string[],
  requirements: Requirement[],
): string[] {
  const current = new Set(requirements.map((row) => row.name.toLowerCase()));
  const merged: string[] = [];
  for (const name of [...previous, ...flagged])
    if (
      current.has(name.toLowerCase()) &&
      !merged.some((kept) => kept.toLowerCase() === name.toLowerCase())
    )
      merged.push(name);
  return merged;
}

// What the last saves flagged, as shown by the notice on the posting's pages.
export type InputWarnings = { requirements: string[]; contacts: string[] };

// The warnings after a save: `patch` is what an edit sent, null for a create. The server looks for contact
// details on a create and when an edit sends a new JD or location, and says nothing when it finds none. So its
// answer replaces the list after those saves, and any other save keeps what was found in the unchanged JD.
export function keepInputWarnings(
  previous: InputWarnings | undefined,
  saved: JobPosting,
  patch: PostingPatch | null,
): InputWarnings {
  const found = saved.input_warnings;
  const jdChecked =
    patch === null ||
    "document_id" in patch ||
    "raw_text" in patch ||
    "location" in patch;
  return {
    requirements: mergeInputWarnings(
      previous?.requirements ?? [],
      found?.unrecognized_requirements ?? [],
      saved.requirements,
    ),
    contacts: jdChecked
      ? (found?.contact_details ?? [])
      : (previous?.contacts ?? []),
  };
}

export const summarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: postingStatusSchema,
  reject_reason: z.string().nullable(),
  location: z.string().nullable(),
  employment_type: z.string().nullable(),
  interview_slot: z.number().int().nullable(),
  core_question_count: z.number().int().nonnegative(),
  target_question_count: z.number().int().min(1).max(100).nullable().optional(),
  review_submitted: z.boolean(),
  review_withdrawn_at: z.iso.datetime({ offset: true }).nullable().optional(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }).optional(),
});
export type PostingSummary = z.infer<typeof summarySchema>;

export const suggestionSchema = z.object({
  title: z.string(),
  seniority_level: levelSchema.nullable(),
  requirements: z.array(requirementSchema),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

// POST /job-postings/check-draft: what the AI would change before the posting is saved. It only advises.
export const draftIssueSchema = z.object({
  field: z.enum([
    "requirement",
    "seniority_level",
    "refinement_note",
    "salary",
    "location",
    "employment_type",
  ]),
  // The name of the requirement, as sent.
  requirement: z.string().optional(),
  // The level the JD describes, for the seniority.
  jd_level: z.string().optional(),
  // What the JD says instead, word for word. Seniority, salary, location and employment type have no reason, and
  // no quote when the AI gave none.
  jd_value: z.string().optional(),
  reason: z.string().optional(),
  suggestion: z.string().optional(),
});
export type DraftIssue = z.infer<typeof draftIssueSchema>;

// POST /job-postings/:id/question-impact: what an unsaved edit means for the posting's questions.
export const questionImpactSchema = z.object({
  changes: z.array(
    z.object({
      kind: z.enum([
        "profession",
        "domain",
        "seniority_level",
        "technology",
        "responsibility",
        "focus",
      ]),
      // Empty for something new, and `after` for something that is gone.
      before: z.string(),
      after: z.string(),
      reason: z.string().optional(),
    }),
  ),
  outdated_question_ids: z.array(z.uuid()),
});
export type QuestionImpact = z.infer<typeof questionImpactSchema>;

// POST /job-postings/documents: the stored PDF and the text read from it.
export const documentSchema = z.object({
  document_id: z.uuid(),
  raw_text: z.string(),
  // Excerpts of the text that look like contact details (rule JP-10). A warning only.
  contact_details: z.array(z.string()).default([]),
});
export type UploadedDocument = z.infer<typeof documentSchema>;

// GET /job-postings/:id/document: a link to the PDF that expires after a few minutes.
export const documentLinkSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  expires_at: z.iso.datetime({ offset: true }),
});

export const voiceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  locale: z.string().nullish(),
  gender: z.string().nullish(),
});
export type Voice = z.infer<typeof voiceSchema>;

// GET /inventory/avatars: the Recruiter's own interviewer models.
export const avatarSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  gender: z.enum(["female", "male"]).optional(),
  personality: z.string(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
});
export type Avatar = z.infer<typeof avatarSchema>;

const envelope = <T extends z.ZodType>(data: T) =>
  z.object({ success: z.literal(true), data });
const page = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    pagination: z.object({
      limit: z.number().int(),
      offset: z.number().int(),
      total: z.number().int(),
    }),
  });

export const postingEnvelopeSchema = envelope(postingSchema);
export const postingPageEnvelopeSchema = envelope(page(summarySchema));
export const suggestionEnvelopeSchema = envelope(suggestionSchema);
export const draftCheckEnvelopeSchema = envelope(
  z.object({ issues: z.array(draftIssueSchema) }),
);
export const questionImpactEnvelopeSchema = envelope(questionImpactSchema);
export const documentEnvelopeSchema = envelope(documentSchema);
export const documentLinkEnvelopeSchema = envelope(documentLinkSchema);
export const voicePageEnvelopeSchema = envelope(page(voiceSchema));
export const avatarPageEnvelopeSchema = envelope(page(avatarSchema));
export type PostingPage = z.infer<typeof postingPageEnvelopeSchema>["data"];

// Limits match the Go validation; lengths count Unicode code points like Go counts runes.
export const TEXT_MIN = 100;
export const TEXT_MAX = 20_000;
export const PDF_MAX_BYTES = 5 * 1024 * 1024;
export const TITLE_MAX = 200;
export const TITLE_MIN = 3;
export const SALARY_MAX = 1_000_000;
export const DETAIL_MAX = 200;
export const NAME_MAX = 200;
export const REQUIREMENTS_MAX = 100;
export const REFINEMENT_NOTE_MAX = 2_000;
const INT32_MAX = 2_147_483_647;
export const MAX_INTERVIEW_DURATION_MINUTES = 120;
export const MAX_TARGET_QUESTION_COUNT = 100;
// The early stop an interview uses when the Recruiter sets none (the API's DefaultEarlyStopRun).
export const DEFAULT_EARLY_STOP_RUN = 3;
// The early_stop_run value that turns the early stop off.
export const EARLY_STOP_OFF = -1;

// The longest early stop a posting may set: the number of core questions its interviews ask. That is the
// bank once it exists (every question is asked), before that the "Total Interview Questions" target, and the
// largest bank while neither is known. The API applies the same rule.
export const maxEarlyStopRun = (
  coreQuestionCount?: number,
  targetQuestionCount?: string,
) => {
  if (coreQuestionCount && coreQuestionCount > 0)
    return Math.min(coreQuestionCount, MAX_TARGET_QUESTION_COUNT);
  const target = Number(targetQuestionCount?.trim());
  if (Number.isInteger(target) && target >= 1)
    return Math.min(target, MAX_TARGET_QUESTION_COUNT);
  return MAX_TARGET_QUESTION_COUNT;
};
export const DEFAULT_TARGET_QUESTION_COUNT = 20;

export const runeLength = (value: string) => Array.from(value).length;

const trimmedLength = (value: string) => runeLength(value.trim());

// Translator for the posting form's messages; the schema is built from it, so a field error is
// already in the active language: `useMemo(() => createPostingFormSchema(v), [v])`.
export type PostingValidation = ReturnType<
  typeof useTranslations<"recruiter.postings.validation">
>;

const optionalDetail = (message: string) =>
  z.string().refine((value) => trimmedLength(value) <= DETAIL_MAX, message);

// Whole numbers typed as text; blank means "not set".
const isWholeAtLeast = (value: string, min: number) =>
  /^\d+$/.test(value) && Number(value) >= min;

const optionalWhole = (
  message: string,
  min: number,
  max: number,
  maxMessage: string,
  existingValue?: number | null,
) =>
  z
    .string()
    .trim()
    .refine((value) => !value || isWholeAtLeast(value, min), {
      message,
      abort: true,
    })
    .refine(
      (value) => Number(value) <= max || Number(value) === existingValue,
      maxMessage,
    );

// The longest a Recruiter may give an approved Candidate to interview: two weeks.
export const MAX_WINDOW_HOURS = 14 * 24;
export const DEFAULT_WINDOW_HOURS = 24;

export const createPostingFormSchema = (
  t: PostingValidation,
  existingInterviewDuration?: number | null,
  coreQuestionCount?: number,
  existingEarlyStopRun?: number | null,
) => {
  const nameProblems: Record<RequirementNameProblem, string> = {
    tooShort: t("requirementNameTooShort"),
    noLetter: t("requirementNameNoLetter"),
    repeated: t("requirementNameRepeated"),
    contact: t("requirementNameContact"),
    injection: t("requirementNameInjection"),
  };
  const base = z.object({
    // The JD is a PDF or typed text, as for a Role Profile. With "pdf", document_id is a newly uploaded
    // PDF ("" keeps the posting's current one) and raw_text and file_name come from that upload: shown,
    // never typed, and the server reads the PDF again. With "text", raw_text is what the Recruiter typed.
    jd_source: z.enum(["pdf", "text"]),
    document_id: z.string(),
    file_name: z.string(),
    raw_text: z.string(),
    title: z
      .string()
      .refine((value) => trimmedLength(value) > 0, t("titleRequired"))
      .refine(
        (value) =>
          trimmedLength(value) === 0 ||
          (trimmedLength(value) >= TITLE_MIN && /\p{L}/u.test(value)),
        t("titleShort", { min: TITLE_MIN }),
      )
      .refine(
        (value) => trimmedLength(value) <= TITLE_MAX,
        t("titleMax", { max: TITLE_MAX }),
      ),
    seniority_level: z
      .union([levelSchema, z.literal("")])
      .refine((value) => value !== "", t("seniorityRequired")),
    requirements: z
      .array(
        z.object({
          name: z
            .string()
            .refine(
              (value) => trimmedLength(value) > 0,
              t("requirementNameRequired"),
            )
            .refine(
              (value) => trimmedLength(value) <= NAME_MAX,
              t("requirementNameMax", { max: NAME_MAX }),
            )
            .superRefine((value, ctx) => {
              // A blank name already has its own message above.
              if (trimmedLength(value) === 0) return;
              const problem = requirementNameProblem(value);
              if (problem)
                ctx.addIssue({
                  code: "custom",
                  message: nameProblems[problem],
                });
            }),
          target: z.enum(requirementTargets),
          type: z.enum(requirementTypes),
        }),
      )
      .min(1, t("requirementsMin"))
      .max(REQUIREMENTS_MAX, t("requirementsMax", { max: REQUIREMENTS_MAX })),
    refinement_note: z
      .string()
      .refine(
        (value) => trimmedLength(value) <= REFINEMENT_NOTE_MAX,
        t("refinementMax", { max: REFINEMENT_NOTE_MAX }),
      )
      .refine((value) => !looksLikeInjection(value), t("refinementInjection")),
    confirmed: z.boolean(),
    location: optionalDetail(t("locationMax", { max: DETAIL_MAX })).refine(
      (value) => value.trim() !== "",
      t("locationRequired"),
    ),
    employment_type: optionalDetail(
      t("employmentTypeMax", { max: DETAIL_MAX }),
    ).refine((value) => value.trim() !== "", t("employmentTypeRequired")),
    salary_min: optionalWhole(
      t("salaryMin"),
      0,
      SALARY_MAX,
      t("salaryLimit"),
    ).refine((value) => value.trim() !== "", t("salaryMinRequired")),
    salary_max: optionalWhole(
      t("salaryMax"),
      0,
      SALARY_MAX,
      t("salaryLimit"),
    ).refine((value) => value.trim() !== "", t("salaryMaxRequired")),
    salary_currency: salaryCurrencySchema,
    interview_duration: optionalWhole(
      t("interviewDuration"),
      1,
      MAX_INTERVIEW_DURATION_MINUTES,
      t("interviewDurationLimit", { max: MAX_INTERVIEW_DURATION_MINUTES }),
      existingInterviewDuration,
    ),
    // Blank means the default of 24 hours.
    interview_window_hours: optionalWhole(
      t("windowHours", { max: MAX_WINDOW_HOURS }),
      1,
      MAX_WINDOW_HOURS,
      t("windowHours", { max: MAX_WINDOW_HOURS }),
    ),
    target_question_count: optionalWhole(
      t("targetQuestionCount", { max: MAX_TARGET_QUESTION_COUNT }),
      1,
      MAX_TARGET_QUESTION_COUNT,
      t("targetQuestionCountLimit", { max: MAX_TARGET_QUESTION_COUNT }),
    ).refine((value) => value.trim() !== "", t("targetQuestionCountRequired")),
    early_stop_run: z.string().trim(),
    early_stop_off: z.boolean(),
    required_avatar_id: z.string().min(1, t("avatarRequired")),
    required_voice_id: z.string().min(1, t("voiceRequired")),
  });

  // Zod v4 skips object-level superRefine when any child field already failed.
  // Intersecting with an independent schema ensures cross-field rules (salary order,
  // early stop, duplicate requirements) always run alongside field-level errors.
  const crossFieldSchema = z
    .custom<z.infer<typeof base>>(() => true)
    .superRefine((values, ctx) => {
      if (!values || typeof values !== "object") return;
      const textLength = trimmedLength(values.raw_text);
      const textIssue =
        values.jd_source === "pdf"
          ? textLength === 0 && t("pdfRequired")
          : textLength === 0
            ? t("textRequired")
            : textLength < TEXT_MIN
              ? t("textTooShort", { min: TEXT_MIN })
              : textLength > TEXT_MAX && t("textTooLong", { max: TEXT_MAX });
      if (textIssue)
        ctx.addIssue({
          code: "custom",
          path: ["raw_text"],
          message: textIssue,
        });
      // Blank uses the default run; with the early stop off the number is not used.
      const run =
        typeof values.early_stop_run === "string"
          ? values.early_stop_run.trim()
          : "";
      // Deleting questions can leave the saved run above the bank. As in the API, that does not block saving
      // other fields: questions may still be added, and submission checks the run again.
      const savedRun =
        Boolean(coreQuestionCount) && run === String(existingEarlyStopRun);
      const earlyStopMax = maxEarlyStopRun(
        coreQuestionCount,
        values.target_question_count,
      );
      if (
        !values.early_stop_off &&
        run !== "" &&
        !savedRun &&
        (!isWholeAtLeast(run, 1) || Number(run) > earlyStopMax)
      )
        ctx.addIssue({
          code: "custom",
          path: ["early_stop_run"],
          message: t("earlyStopRunLimit", { max: earlyStopMax }),
        });
      const seen = new Set<string>();
      if (Array.isArray(values.requirements)) {
        values.requirements.forEach((row, index) => {
          if (!row || typeof row.name !== "string") return;
          const key = `${row.name.trim().toLowerCase()}\u0000${row.target}`;
          if (row.name.trim() && seen.has(key))
            ctx.addIssue({
              code: "custom",
              path: ["requirements", index, "name"],
              message: t("requirementDuplicate"),
            });
          seen.add(key);
        });
      }
      const min =
        typeof values.salary_min === "string" ? values.salary_min.trim() : "";
      const max =
        typeof values.salary_max === "string" ? values.salary_max.trim() : "";
      if (max !== "" && Number(max) === 0)
        ctx.addIssue({
          code: "custom",
          path: ["salary_max"],
          message: t("salaryPositive"),
        });
      else if (
        isWholeAtLeast(min, 0) &&
        isWholeAtLeast(max, 0) &&
        Number(min) <= INT32_MAX &&
        Number(max) <= INT32_MAX &&
        Number(min) > Number(max)
      )
        ctx.addIssue({
          code: "custom",
          path: ["salary_max"],
          message: t("salaryOrder"),
        });
    });

  return z.intersection(base, crossFieldSchema);
};
export type PostingValues = z.infer<ReturnType<typeof createPostingFormSchema>>;

export const emptyPostingValues: PostingValues = {
  jd_source: "pdf",
  document_id: "",
  file_name: "",
  raw_text: "",
  title: "",
  seniority_level: "",
  requirements: [],
  refinement_note: "",
  confirmed: false,
  location: "",
  employment_type: "",
  salary_min: "",
  salary_max: "",
  salary_currency: DEFAULT_SALARY_CURRENCY,
  interview_duration: "",
  interview_window_hours: String(DEFAULT_WINDOW_HOURS),
  target_question_count: String(DEFAULT_TARGET_QUESTION_COUNT),
  early_stop_run: "",
  early_stop_off: false,
  required_avatar_id: "",
  required_voice_id: "",
};

const numberText = (value: number | null) =>
  value === null ? "" : String(value);

export function postingValues(posting: JobPosting): PostingValues {
  return {
    // A posting without a PDF has a typed JD (or one stored before PDF upload).
    jd_source: posting.has_document ? "pdf" : "text",
    document_id: "",
    file_name: "",
    raw_text: posting.raw_text,
    title: posting.title,
    seniority_level: posting.seniority_level,
    requirements: posting.requirements.map((row) => ({ ...row })),
    refinement_note: posting.refinement_note,
    // Asked again only if the Recruiter changes the seniority or requirements.
    confirmed: false,
    location: posting.location ?? "",
    employment_type: posting.employment_type ?? "",
    salary_min: numberText(posting.salary_min),
    salary_max: numberText(posting.salary_max),
    salary_currency: posting.salary_currency,
    interview_duration: numberText(posting.interview_duration),
    interview_window_hours: numberText(posting.interview_window_hours),
    target_question_count: numberText(posting.target_question_count ?? null),
    early_stop_run:
      posting.early_stop_run === EARLY_STOP_OFF
        ? ""
        : numberText(posting.early_stop_run ?? null),
    early_stop_off: posting.early_stop_run === EARLY_STOP_OFF,
    required_avatar_id: posting.required_avatar?.id ?? "",
    required_voice_id: posting.required_voice?.id ?? "",
  };
}

const detail = (value: string) => value.trim() || null;
const whole = (value: string) =>
  value.trim() === "" ? null : Number(value.trim());
const requirementRows = (rows: PostingValues["requirements"]) =>
  rows.map((row) => ({
    name: row.name.trim(),
    target: row.target,
    type: row.type,
  }));

// The JD of a save: the uploaded PDF, or the typed text. The API takes one of them, never both.
type JdBody = { document_id?: string; raw_text?: string };
const jdBody = (values: PostingValues): JdBody =>
  values.jd_source === "text"
    ? { raw_text: values.raw_text }
    : { document_id: values.document_id };

// Body for POST /job-postings. Only the fields the Go DTO accepts; it rejects unknown ones.
export function createBody(values: PostingValues) {
  return {
    title: values.title.trim(),
    ...jdBody(values),
    // Validation already rejected a blank seniority; parsing narrows the type without a cast.
    seniority_level: levelSchema.parse(values.seniority_level),
    requirements: requirementRows(values.requirements),
    refinement_note: values.refinement_note.trim(),
    location: detail(values.location),
    employment_type: detail(values.employment_type),
    salary_min: whole(values.salary_min),
    salary_max: whole(values.salary_max),
    salary_currency: DEFAULT_SALARY_CURRENCY,
    interview_duration: whole(values.interview_duration),
    interview_window_hours: whole(values.interview_window_hours),
    target_question_count: whole(values.target_question_count),
    early_stop_run: values.early_stop_off
      ? EARLY_STOP_OFF
      : whole(values.early_stop_run),
    required_avatar_id: values.required_avatar_id,
    required_voice_id: values.required_voice_id,
  };
}

export type CreatePostingBody = ReturnType<typeof createBody> & {
  // The AI already read the requirement names, so the save does not warn about them again.
  requirements_checked?: true;
};

// Body for POST /job-postings/check-draft: the fields the questions and the Admin's review depend on.
export function draftBody(values: PostingValues) {
  const body = createBody(values);
  return {
    title: body.title,
    seniority_level: body.seniority_level,
    requirements: body.requirements,
    refinement_note: body.refinement_note,
    location: body.location,
    employment_type: body.employment_type,
    salary_min: body.salary_min,
    salary_max: body.salary_max,
    salary_currency: body.salary_currency,
    raw_text: values.raw_text,
  };
}
export type DraftBody = ReturnType<typeof draftBody>;
export type PostingPatch = Partial<CreatePostingBody> & {
  // Without it, an edit of what a rejected posting's questions were written from deletes them all.
  keep_questions?: boolean;
  remove_question_ids?: string[];
};

const sameRequirements = (a: Requirement[], b: Requirement[]) =>
  a.length === b.length &&
  a.every(
    (row, index) =>
      row.name === b[index]?.name &&
      row.target === b[index]?.target &&
      row.type === b[index]?.type,
  );

// Body for PATCH /job-postings/:id: only what changed, so a locked field that was not touched is
// never sent. The JD is only sent when a new PDF was uploaded or the typed text differs from the saved JD
// (possible only after a rejection); typed text over a PDF replaces the PDF.
export function postingPatch(
  values: PostingValues,
  posting: JobPosting,
): PostingPatch {
  const next = createBody(values);
  const patch: PostingPatch = {};
  if (next.title !== posting.title) patch.title = next.title;
  if (next.document_id) patch.document_id = next.document_id;
  if (
    next.raw_text !== undefined &&
    (posting.has_document || next.raw_text !== posting.raw_text)
  )
    patch.raw_text = next.raw_text;
  if (next.seniority_level !== posting.seniority_level)
    patch.seniority_level = next.seniority_level;
  if (!sameRequirements(next.requirements, posting.requirements))
    patch.requirements = next.requirements;
  if (next.refinement_note !== posting.refinement_note)
    patch.refinement_note = next.refinement_note;
  if (next.location !== posting.location) patch.location = next.location;
  if (next.employment_type !== posting.employment_type)
    patch.employment_type = next.employment_type;
  // A salary can be changed but not removed: the API refuses null for these.
  if (next.salary_min !== null && next.salary_min !== posting.salary_min)
    patch.salary_min = next.salary_min;
  if (next.salary_max !== null && next.salary_max !== posting.salary_max)
    patch.salary_max = next.salary_max;
  if (next.interview_duration !== posting.interview_duration)
    patch.interview_duration = next.interview_duration;
  const windowHours = next.interview_window_hours ?? DEFAULT_WINDOW_HOURS;
  if (windowHours !== posting.interview_window_hours)
    patch.interview_window_hours = windowHours;
  if (next.target_question_count !== (posting.target_question_count ?? null))
    patch.target_question_count = next.target_question_count;
  if (next.early_stop_run !== (posting.early_stop_run ?? null))
    patch.early_stop_run = next.early_stop_run;
  if (next.required_avatar_id !== (posting.required_avatar?.id ?? ""))
    patch.required_avatar_id = next.required_avatar_id;
  if (next.required_voice_id !== (posting.required_voice?.id ?? ""))
    patch.required_voice_id = next.required_voice_id;
  return patch;
}

// What the editor may change: only rejected postings can be edited and resubmitted.
export function postingLocks(posting: JobPosting) {
  const editable = posting.status === "rejected";
  return {
    editable,
    textEditable: posting.status === "rejected",
    // While pending, the question bank was generated from these; changing them needs the bank
    // deleted first. A rejection clears the bank on the next change.
    requirementsLocked:
      posting.status === "pending" && posting.core_question_count > 0,
  };
}
