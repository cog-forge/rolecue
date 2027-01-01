import { z } from "zod";

// Mirrors api/internal/pkg/bizsettings.Values and the Admin response of GET/PUT /admin/business-settings.
// Every value is a whole number; the server owns the bounds and sends them, so this file never hard-codes one.
export const settingKeys = [
  "practice_price_coins",
  "inventory_slot_price_coins",
  "interview_slot_price_coins",
  "marketplace_min_price_coins",
  "marketplace_max_price_coins",
  "core_questions",
  "follow_ups_per_question",
  "question_bank_size",
  "min_questions_per_topic",
  "abandoned_session_minutes",
  "stale_recording_grace_minutes",
  "reusable_question_bank_limit",
  "max_active_job_postings",
  "daily_ai_actions_limit",
  "clarifications_per_question",
  "clarifications_per_session",
] as const;
export type SettingKey = (typeof settingKeys)[number];

// The form's three sections, in the order the Admin sees them.
export const settingGroups = [
  {
    id: "prices",
    keys: [
      "practice_price_coins",
      "inventory_slot_price_coins",
      "interview_slot_price_coins",
      "marketplace_min_price_coins",
      "marketplace_max_price_coins",
    ],
  },
  {
    id: "interview",
    keys: [
      "core_questions",
      "follow_ups_per_question",
      "question_bank_size",
      "min_questions_per_topic",
      "clarifications_per_question",
      "clarifications_per_session",
    ],
  },
  {
    id: "lifecycle",
    keys: ["abandoned_session_minutes", "stale_recording_grace_minutes"],
  },
  {
    id: "quotas",
    keys: ["reusable_question_bank_limit", "daily_ai_actions_limit"],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  keys: ReadonlyArray<SettingKey>;
}>;

// What the number means, which picks the unit printed next to the input.
export const settingUnits: Record<
  SettingKey,
  | "coins"
  | "count"
  | "followUps"
  | "minutes"
  | "postings"
  | "actions"
  | "rephrasings"
> = {
  practice_price_coins: "coins",
  inventory_slot_price_coins: "coins",
  interview_slot_price_coins: "coins",
  marketplace_min_price_coins: "coins",
  marketplace_max_price_coins: "coins",
  core_questions: "count",
  follow_ups_per_question: "followUps",
  question_bank_size: "count",
  min_questions_per_topic: "count",
  abandoned_session_minutes: "minutes",
  stale_recording_grace_minutes: "minutes",
  reusable_question_bank_limit: "count",
  max_active_job_postings: "postings",
  daily_ai_actions_limit: "actions",
  clarifications_per_question: "rephrasings",
  clarifications_per_session: "rephrasings",
};

// The settings whose side effects the page spells out next to the input (admin.businessSettings.fields.<key>.warning).
export const warnedSettingKeys = [
  "practice_price_coins",
  "interview_slot_price_coins",
  "core_questions",
  "question_bank_size",
  "reusable_question_bank_limit",
] as const satisfies ReadonlyArray<SettingKey>;
export type WarnedSettingKey = (typeof warnedSettingKeys)[number];

export function warnedKey(key: SettingKey): WarnedSettingKey | null {
  return (warnedSettingKeys as ReadonlyArray<SettingKey>).includes(key)
    ? (key as WarnedSettingKey)
    : null;
}

const wholeNumber = z.number().int();
export const settingValuesSchema = z.object({
  practice_price_coins: wholeNumber,
  inventory_slot_price_coins: wholeNumber,
  interview_slot_price_coins: wholeNumber,
  marketplace_min_price_coins: wholeNumber,
  marketplace_max_price_coins: wholeNumber,
  core_questions: wholeNumber,
  follow_ups_per_question: wholeNumber,
  question_bank_size: wholeNumber,
  min_questions_per_topic: wholeNumber,
  abandoned_session_minutes: wholeNumber,
  stale_recording_grace_minutes: wholeNumber,
  reusable_question_bank_limit: wholeNumber,
  max_active_job_postings: wholeNumber,
  daily_ai_actions_limit: wholeNumber,
  // KAN-414: caps on the model rephrasings of a practice Candidate; an older API without them means the defaults.
  clarifications_per_question: wholeNumber.default(2),
  clarifications_per_session: wholeNumber.default(8),
  // KAN-392: the early stop switch. The one setting that is not a number; an older API without it means on.
  adaptive_interview: z.boolean().default(true),
  // KAN-419: voice interruption in practice (Azure Voice Live); an older API without it means off.
  voice_interrupt_enabled: z.boolean().default(false),
});
export type SettingValues = z.infer<typeof settingValuesSchema>;

const boundSchema = z.object({ min: wholeNumber, max: wholeNumber });
export type SettingBound = z.infer<typeof boundSchema>;

export const businessSettingsSchema = z.object({
  // 0 means nothing was saved yet and `values` are the defaults.
  version: z.number().int().nonnegative(),
  values: settingValuesSchema,
  defaults: settingValuesSchema,
  bounds: z.record(z.string(), boundSchema),
  updated_at: z.iso.datetime({ offset: true }).nullable(),
  updated_by_name: z.string(),
});
export type BusinessSettings = z.infer<typeof businessSettingsSchema>;

export const businessSettingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: businessSettingsSchema,
});

// The form keeps what the Admin typed as text, so an empty or half-typed field is not silently a number.
export type SettingsForm = Record<SettingKey, string>;

export function toForm(values: SettingValues): SettingsForm {
  return Object.fromEntries(
    settingKeys.map((key) => [key, String(values[key])]),
  ) as SettingsForm;
}

export type FieldErrorCode =
  | "required"
  | "integer"
  | "range"
  | "minAboveMax"
  | "aboveBank"
  | "aboveSession";

// The other cross-field rules of the server: the first field may not exceed the second.
const atMost: [SettingKey, SettingKey, FieldErrorCode][] = [
  ["core_questions", "question_bank_size", "aboveBank"],
  ["min_questions_per_topic", "question_bank_size", "aboveBank"],
  ["clarifications_per_question", "clarifications_per_session", "aboveSession"],
];
export type FieldError = { code: FieldErrorCode; min?: number; max?: number };
export type FormErrors = Partial<Record<SettingKey, FieldError>>;

// Checks every field against the server's bounds and the one cross-field rule (the marketplace minimum may
// not exceed its maximum). The server checks the same things; this only spares the round trip.
export function validateForm(
  form: SettingsForm,
  bounds: Record<string, SettingBound>,
): FormErrors {
  const errors: FormErrors = {};
  for (const key of settingKeys) {
    const text = form[key].trim();
    const bound = bounds[key];
    if (text === "") {
      errors[key] = { code: "required" };
      continue;
    }
    // A negative whole number is out of range, not "not a whole number".
    if (!/^-?\d+$/.test(text)) {
      errors[key] = { code: "integer" };
      continue;
    }
    const value = Number(text);
    if (bound && (value < bound.min || value > bound.max)) {
      errors[key] = { code: "range", min: bound.min, max: bound.max };
    }
  }
  if (
    !errors.marketplace_min_price_coins &&
    !errors.marketplace_max_price_coins &&
    Number(form.marketplace_min_price_coins) >
      Number(form.marketplace_max_price_coins)
  ) {
    errors.marketplace_min_price_coins = { code: "minAboveMax" };
  }
  for (const [small, large, code] of atMost) {
    if (
      !errors[small] &&
      !errors[large] &&
      Number(form[small]) > Number(form[large])
    )
      errors[small] = { code };
  }
  return errors;
}

// The settings that are on or off rather than a number, in display order.
export const switchKeys = [
  "adaptive_interview",
  "voice_interrupt_enabled",
] as const;
export type SwitchKey = (typeof switchKeys)[number];
export type Switches = Record<SwitchKey, boolean>;

export function toSwitches(values: SettingValues): Switches {
  return {
    adaptive_interview: values.adaptive_interview,
    voice_interrupt_enabled: values.voice_interrupt_enabled,
  };
}

// The request values of a form that passed validateForm, with the switches.
export function toValues(
  form: SettingsForm,
  switches: Switches,
): SettingValues {
  return {
    ...(Object.fromEntries(
      settingKeys.map((key) => [key, Number(form[key].trim())]),
    ) as Omit<SettingValues, SwitchKey>),
    ...switches,
  };
}

// The settings whose text differs from the loaded values, in display order.
export function changedKeys(
  form: SettingsForm,
  saved: SettingValues,
): SettingKey[] {
  return settingKeys.filter((key) => form[key].trim() !== String(saved[key]));
}
