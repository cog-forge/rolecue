import { apiError } from "@/features/recruiter/job-postings/utils/api-error";
import { getQuestion, patchQuestion } from "../api/qbank2";
import type { PatchBody, WorkItem } from "../api/types";

type Fields = Omit<PatchBody, "expected_updated_at">;

// Maps each patch key to the work-item property it changes, for the field-by-field stale merge (spec §7).
const PROP: Record<string, keyof WorkItem> = {
  content: "content",
  expected_answer: "expected_answer",
  rubric_id: "rubric_id",
  topic_id: "topic_id",
  level_id: "level_id",
  difficulty: "difficulty",
  question_type: "question_type",
  status_key: "status_key",
  answer_time_seconds: "answer_time_seconds",
  follow_up_probes: "follow_up_probes",
  red_flags: "red_flags",
  private_notes: "private_notes",
  clarification: "clarification",
  label_ids: "labels",
  custom_fields: "custom_fields",
};

export class FieldConflictError extends Error {
  constructor(
    public readonly fields: string[],
    public readonly latest: WorkItem,
  ) {
    super("field conflict");
  }
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Saves only the fields the user touched. On a stale write the latest copy is loaded: fields the other
 * writer did not touch are retried against it silently, fields both sides changed raise FieldConflictError
 * so the UI can offer "keep mine / use theirs".
 */
export async function saveFields(
  base: WorkItem,
  fields: Fields,
): Promise<WorkItem> {
  try {
    return await patchQuestion(base.id, {
      ...fields,
      expected_updated_at: base.updated_at,
    });
  } catch (error) {
    if (apiError(error).code !== "QUESTION_BANK_STALE") throw error;
    const latest = await getQuestion(base.id);
    const conflicts = Object.keys(fields).filter((k) => {
      const prop = PROP[k];
      if (!prop) return false;
      return (
        !same(base[prop], latest[prop]) &&
        !same(fieldValue(latest, k, fields), fields[k as keyof Fields])
      );
    });
    if (conflicts.length > 0) throw new FieldConflictError(conflicts, latest);
    return patchQuestion(base.id, {
      ...fields,
      expected_updated_at: latest.updated_at,
    });
  }
}

function fieldValue(item: WorkItem, key: string, fields: Fields): unknown {
  if (key === "label_ids") return item.labels.map((l) => l.id).sort();
  void fields;
  return item[PROP[key]];
}
