import { describe, expect, it } from "vitest";
import {
  businessSettingsSchema,
  changedKeys,
  settingGroups,
  settingKeys,
  settingValuesSchema,
  settingUnits,
  toForm,
  toValues,
  validateForm,
  warnedKey,
  type SettingBound,
  type SettingValues,
} from "@/features/admin/business-settings/schemas/business-settings-schema";

const values: SettingValues = {
  practice_price_coins: 5,
  inventory_slot_price_coins: 1,
  interview_slot_price_coins: 1,
  marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 1_000_000,
  core_questions: 8,
  follow_ups_per_question: 1,
  question_bank_size: 50,
  min_questions_per_topic: 5,
  abandoned_session_minutes: 15,
  stale_recording_grace_minutes: 5,
  reusable_question_bank_limit: 100,
  max_active_job_postings: 20,
  daily_ai_actions_limit: 100,
  clarifications_per_question: 2,
  clarifications_per_session: 8,
  adaptive_interview: true,
  voice_interrupt_enabled: false,
};
const bounds: Record<string, SettingBound> = {
  practice_price_coins: { min: 0, max: 1000 },
  inventory_slot_price_coins: { min: 1, max: 1000 },
  interview_slot_price_coins: { min: 1, max: 1000 },
  marketplace_min_price_coins: { min: 1, max: 1_000_000 },
  marketplace_max_price_coins: { min: 1, max: 1_000_000 },
  core_questions: { min: 1, max: 20 },
  follow_ups_per_question: { min: 0, max: 3 },
  question_bank_size: { min: 5, max: 100 },
  min_questions_per_topic: { min: 5, max: 20 },
  abandoned_session_minutes: { min: 1, max: 1440 },
  stale_recording_grace_minutes: { min: 1, max: 60 },
  reusable_question_bank_limit: { min: 1, max: 50000 },
  max_active_job_postings: { min: 1, max: 1000 },
  daily_ai_actions_limit: { min: 1, max: 10000 },
  clarifications_per_question: { min: 0, max: 5 },
  clarifications_per_session: { min: 0, max: 50 },
};

describe("catalog of settings", () => {
  it("lists every setting exactly once across the three groups, in a unit", () => {
    const grouped = settingGroups.flatMap((group) => [...group.keys]);
    // The posting limit no longer exists as a screen; its stored value is only carried through on save.
    const shown = settingKeys.filter(
      (key) => key !== "max_active_job_postings",
    );
    expect([...grouped].sort()).toEqual([...shown].sort());
    expect(new Set(grouped).size).toBe(shown.length);
    for (const key of settingKeys) expect(settingUnits[key]).toBeDefined();
  });

  it("marks only the settings with side effects as warned", () => {
    expect(warnedKey("core_questions")).toBe("core_questions");
    expect(warnedKey("practice_price_coins")).toBe("practice_price_coins");
    expect(warnedKey("abandoned_session_minutes")).toBeNull();
  });

  it("parses the server response and refuses a fractional value", () => {
    const response = {
      version: 2,
      values,
      defaults: values,
      bounds,
      updated_at: "2026-12-06T06:00:00Z",
      updated_by_name: "Ada",
    };
    expect(businessSettingsSchema.parse(response).version).toBe(2);
    expect(() =>
      businessSettingsSchema.parse({
        ...response,
        values: { ...values, core_questions: 4.5 },
      }),
    ).toThrow();
  });
});

describe("validateForm", () => {
  it("accepts the saved values", () => {
    expect(validateForm(toForm(values), bounds)).toEqual({});
  });

  it("accepts the edges of every range", () => {
    for (const key of settingKeys) {
      for (const edge of [bounds[key].min, bounds[key].max]) {
        const form = toForm(values);
        form[key] = String(edge);
        // The marketplace edges only clash with each other, which the cross-field rule covers separately.
        if (key === "marketplace_min_price_coins" && edge > 1_000_000) continue;
        expect(validateForm(form, bounds)[key]).toBeUndefined();
      }
    }
  });

  it("names the field and the range when a value is outside it", () => {
    const form = toForm(values);
    form.core_questions = "21";
    form.follow_ups_per_question = "4";
    form.min_questions_per_topic = "4";
    expect(validateForm(form, bounds)).toEqual({
      core_questions: { code: "range", min: 1, max: 20 },
      follow_ups_per_question: { code: "range", min: 0, max: 3 },
      min_questions_per_topic: { code: "range", min: 5, max: 20 },
    });
  });

  it("refuses an empty field, a fraction, a sign and text", () => {
    for (const [text, code] of [
      ["", "required"],
      ["   ", "required"],
      ["4.5", "integer"],
      ["-3", "integer"],
      ["+3", "integer"],
      ["1e2", "integer"],
      ["abc", "integer"],
    ] as const) {
      const form = toForm(values);
      form.practice_price_coins = text;
      expect(validateForm(form, bounds).practice_price_coins?.code).toBe(code);
    }
  });

  it("allows a free practice session but never a free slot", () => {
    const form = toForm(values);
    form.practice_price_coins = "0";
    form.inventory_slot_price_coins = "0";
    form.interview_slot_price_coins = "0";
    const errors = validateForm(form, bounds);
    expect(errors.practice_price_coins).toBeUndefined();
    expect(errors.inventory_slot_price_coins?.code).toBe("range");
    expect(errors.interview_slot_price_coins?.code).toBe("range");
  });

  it("refuses a marketplace minimum above the maximum, and accepts them equal", () => {
    const form = toForm(values);
    form.marketplace_min_price_coins = "500";
    form.marketplace_max_price_coins = "400";
    expect(validateForm(form, bounds).marketplace_min_price_coins?.code).toBe(
      "minAboveMax",
    );
    form.marketplace_max_price_coins = "500";
    expect(validateForm(form, bounds)).toEqual({});
  });

  it("treats a setting turned off at startup (0 bank size) as needing a value", () => {
    const form = toForm({ ...values, question_bank_size: 0 });
    expect(validateForm(form, bounds).question_bank_size?.code).toBe("range");
  });
});

describe("form conversions", () => {
  it("round-trips every value, trimming whitespace", () => {
    const form = toForm(values);
    form.core_questions = "  6 ";
    expect(
      toValues(form, {
        adaptive_interview: true,
        voice_interrupt_enabled: false,
      }),
    ).toEqual({ ...values, core_questions: 6 });
  });

  it("carries the early stop switch (KAN-392)", () => {
    expect(
      toValues(toForm(values), {
        adaptive_interview: false,
        voice_interrupt_enabled: false,
      }).adaptive_interview,
    ).toBe(false);
  });

  it("carries the voice interruption switch (KAN-419)", () => {
    expect(
      toValues(toForm(values), {
        adaptive_interview: true,
        voice_interrupt_enabled: true,
      }).voice_interrupt_enabled,
    ).toBe(true);
  });

  it("reads an older API without the voice interruption switch as off", () => {
    const older: Partial<SettingValues> = { ...values };
    delete older.voice_interrupt_enabled;
    expect(settingValuesSchema.parse(older).voice_interrupt_enabled).toBe(
      false,
    );
  });

  it("reports only the settings that differ, in display order", () => {
    const form = toForm(values);
    expect(changedKeys(form, values)).toEqual([]);
    form.stale_recording_grace_minutes = "9";
    form.practice_price_coins = "7";
    expect(changedKeys(form, values)).toEqual([
      "practice_price_coins",
      "stale_recording_grace_minutes",
    ]);
    form.practice_price_coins = " 5 ";
    expect(changedKeys(form, values)).toEqual([
      "stale_recording_grace_minutes",
    ]);
  });
});
