import { describe, expect, it } from "vitest";
import axios from "axios";
import {
  extractDuplicateConflict,
  reusableBankKeys,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import {
  bulkClassifyEnvelopeSchema,
  bulkSavePreviewEnvelopeSchema,
  duplicateConflictDetailsSchema,
  reusableBankListEnvelopeSchema,
  reusableQuestionFormSchema,
  runeLength,
  wordCount,
} from "@/features/recruiter/reusable-bank/schemas/reusable-bank-schema";
import { questionBankKeys } from "@/features/recruiter/question-bank/api/question-bank";

describe("reusable-bank schemas & API helpers", () => {
  it("uses a distinct TanStack Query root key from posting questionBankKeys", () => {
    const userId = "00000000-0000-4000-8000-000000000010";
    expect(reusableBankKeys.all(userId)[0]).toBe("reusable-question-bank");
    expect(reusableBankKeys.all(userId)[0]).not.toBe(
      questionBankKeys.all(userId)[0],
    );
  });

  it("validates form bounds for content, reference answer, and tags", () => {
    const ok = reusableQuestionFormSchema.safeParse({
      content: "Explain C++ RAII and unique_ptr ownership.",
      tags: ["c++", "memory"],
      level_id: "00000000-0000-4000-8000-000000000003",
      difficulty: "medium",
      question_type: "",
      rubric_id: "",
      expected_answer: "RAII binds resource cleanup to object lifetime.",
    });
    expect(ok.success).toBe(true);

    // A reference answer has no length limit: far past the old 100 words / 1000 characters is fine.
    const longAnswer = reusableQuestionFormSchema.safeParse({
      content: "Explain MVCC?",
      tags: [],
      level_id: "",
      difficulty: "",
      question_type: "",
      rubric_id: "",
      expected_answer: Array.from({ length: 5000 }, () => "word").join(" "),
    });
    expect(longAnswer.success).toBe(true);
    expect(wordCount("  one   two three ")).toBe(3);
    expect(runeLength("  C++  ")).toBe(3);
  });

  it("parses paginated list response envelope with summary counts", () => {
    const parsed = reusableBankListEnvelopeSchema.parse({
      success: true,
      data: {
        items: [
          {
            id: "00000000-0000-4000-8000-000000000101",
            source_type: "manual",
            content: "How does PostgreSQL MVCC work?",
            tags: ["postgresql", "databases"],
            level_id: "00000000-0000-4000-8000-000000000004",
            level_name: "senior",
            difficulty: "hard",
            rubric_id: "00000000-0000-4000-8000-000000000201",
            rubric_name: "Technical depth",
            expected_answer: "Snapshot isolation via row versioning.",
            is_active: true,
            rubric_needs_update: false,
            answer_missing: false,
            ready_for_import: true,
            import_count: 2,
            last_imported_at: "2026-12-08T10:00:00Z",
            created_at: "2026-12-01T10:00:00Z",
            updated_at: "2026-12-08T10:00:00Z",
          },
        ],
        pagination: { limit: 20, offset: 0, total: 1 },
        summary: {
          active_count: 1,
          archived_count: 0,
          needs_attention_count: 0,
          max_capacity: 1000,
        },
      },
    });
    expect(parsed.data.summary.max_capacity).toBe(1000);
    expect(parsed.data.items[0]?.ready_for_import).toBe(true);
  });

  it("extracts structured 409 duplicate/similar conflict details from Axios errors", () => {
    const err = new axios.AxiosError("Conflict");
    err.response = {
      status: 409,
      statusText: "Conflict",
      headers: {},
      config: {} as never,
      data: {
        success: false,
        error: {
          code: "QUESTION_BANK_SIMILAR_FOUND",
          message: "similar found",
          details: {
            existing: {
              id: "00000000-0000-4000-8000-000000000101",
              content: "How do Go channels work?",
              rubric_id: null,
              expected_answer: null,
              tags: ["go"],
              level_id: null,
              difficulty: "medium",
              updated_at: "2026-12-08T10:00:00Z",
            },
            similarity_score: 0.85,
          },
        },
      },
    };
    const conflict = extractDuplicateConflict(err);
    expect(conflict).not.toBeNull();
    expect(conflict?.code).toBe("QUESTION_BANK_SIMILAR_FOUND");
    expect(conflict?.details.similarity_score).toBe(0.85);
    expect(conflict?.details.existing.content).toBe("How do Go channels work?");
  });

  it("accepts custom question_type keys in list, conflict, bulk preview, and classify schemas", () => {
    const id = "00000000-0000-4000-8000-000000000101";
    const listParsed = reusableBankListEnvelopeSchema.parse({
      success: true,
      data: {
        items: [
          {
            id,
            source_type: "manual",
            content: "Walk through a case study.",
            tags: [],
            level_id: null,
            level_name: null,
            difficulty: "expert",
            question_type: "case_study",
            rubric_id: null,
            rubric_name: null,
            expected_answer: null,
            is_active: true,
            rubric_needs_update: false,
            answer_missing: true,
            ready_for_import: false,
            import_count: 0,
            last_imported_at: null,
            created_at: "2026-12-01T10:00:00Z",
            updated_at: "2026-12-08T10:00:00Z",
          },
        ],
        pagination: { limit: 20, offset: 0, total: 1 },
        summary: {
          active_count: 1,
          archived_count: 0,
          needs_attention_count: 0,
          max_capacity: 1000,
        },
      },
    });
    expect(listParsed.data.items[0]?.question_type).toBe("case_study");

    const conflictParsed = duplicateConflictDetailsSchema.parse({
      existing: {
        id,
        content: "Walk through a case study.",
        rubric_id: null,
        expected_answer: null,
        tags: [],
        level_id: null,
        difficulty: "expert",
        question_type: "live_coding",
        updated_at: "2026-12-08T10:00:00Z",
      },
      similarity_score: 0.92,
    });
    expect(conflictParsed.existing.question_type).toBe("live_coding");

    const previewParsed = bulkSavePreviewEnvelopeSchema.parse({
      success: true,
      data: {
        items: [
          {
            core_question_id: id,
            content: "Walk through a case study.",
            rubric_id: null,
            rubric_name: null,
            expected_answer: null,
            level_id: null,
            tags: [],
            difficulty: "expert",
            question_type: "case_study",
            status: "new",
          },
        ],
        summary: {
          active_count: 1,
          archived_count: 0,
          needs_attention_count: 0,
          max_capacity: 100,
        },
      },
    });
    expect(previewParsed.data.items[0]?.question_type).toBe("case_study");

    const classifyParsed = bulkClassifyEnvelopeSchema.parse({
      success: true,
      data: {
        items: [
          {
            core_question_id: id,
            question_type: "case_study",
            difficulty: "expert",
            tags: ["architecture"],
          },
        ],
      },
    });
    expect(classifyParsed.data.items[0]?.question_type).toBe("case_study");
    expect(classifyParsed.data.items[0]?.difficulty).toBe("expert");
  });
});
