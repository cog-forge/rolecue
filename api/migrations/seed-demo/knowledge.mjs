import { createHash } from "node:crypto";
import { id, day, hour, mediaPrefix } from "./core.mjs";

// A Recruiter's knowledge library (reverse questions, KAN-416). Never `active`: the seed has no real embeddings,
// so the demo uploads and approves a fresh document instead. What the library shows:
//   handbook-2025  was active, answered Candidates (older reverse replies cite it), then deleted (which also
//                  removed its posting links: only active documents can be linked)
//   handbook-2026  its replacement, processed and waiting for the Recruiter's approval (review)
//   benefits       another document in review
//   one or two     failed documents, each with a different reason
const handbook = [
  ["Working hours", "Teams agree core hours from 10:00 to 16:00. Outside them, people plan their own time."],
  ["Remote work", "Engineers may work remotely up to three days a week. Onboarding weeks are in the office."],
  ["Interview process", "After the technical interview, the hiring manager decides within five working days."],
  ["Growth", "Each engineer has a yearly learning budget and a mentor from another team."],
];
const benefits = [
  ["Leave", "Fifteen days of paid leave per year, rising by one day for every two years of service."],
  ["Health", "Private health insurance covers the employee and two family members."],
  ["Equipment", "New hires choose a laptop and receive a one-off allowance for a home office."],
];
const failures = [
  ["Signed offer template (scan)", "offer-template-scan.pdf", "application/pdf", "scanned"],
  ["Interview FAQ draft", "faq-draft.md", "text/markdown", "empty"],
  ["Org chart", "org-chart.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "provider_error"],
  ["Office photos", "office-photos.pdf", "application/pdf", "too_large"],
];

export function knowledgeKey(documentId) {
  return `${mediaPrefix}/knowledge/${documentId}.pdf`;
}

// A stand-in for a real embedding: hashed word counts, normalized. Similar wording lands close together, so
// full-text and vector retrieval roughly agree, but it is not a model embedding.
function demoEmbedding(text) {
  const vector = new Array(1536).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const hash = createHash("sha256").update(word).digest();
    vector[hash.readUInt16BE(0) % 1536] += hash[2] & 1 ? 1 : -1;
  }
  const norm = Math.hypot(...vector) || 1;
  return `[${vector.map((value) => (value / norm).toFixed(6)).join(",")}]`;
}

export function knowledgeDocuments(recruiter) {
  const doc = (key) => id("knowledge", recruiter.id, key);
  return {
    old: doc("handbook-2025"),
    current: doc("handbook-2026"),
    benefits: doc("benefits"),
    processing: doc("processing"),
    failed: failures.map(([title]) => doc(title)),
  };
}

// The passages a former active document answered from; reverse replies cite them.
export function citedPassages(recruiter) {
  const { old } = knowledgeDocuments(recruiter);
  return handbook.map((_, index) => id("passage", old, index + 1));
}

export function knowledgeFixtures(add, recruiter, index, time) {
  const docs = knowledgeDocuments(recruiter);
  const passages = (documentId, sections, title) => {
    for (const [ordinal, [section, content]] of sections.entries()) {
      add("recruiter_document_passages", {
        id: id("passage", documentId, ordinal + 1),
        document_id: documentId,
        ordinal: ordinal + 1,
        section_title: section,
        content,
        embedding: demoEmbedding(`${title} ${section} ${content}`),
        embedding_model: "rolecue-demo-hashed-words",
        created_at: time(-40 * day),
      });
    }
  };
  const row = (documentId, title, fileName, mimeType, status, extra = {}) =>
    add("recruiter_documents", {
      id: documentId,
      recruiter_id: recruiter.id,
      title,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: 48_000 + title.length * 1_000,
      object_key: knowledgeKey(documentId),
      status,
      failure_reason: null,
      replaces_id: null,
      processing_started_at: null,
      created_at: time(-60 * day),
      updated_at: time(-40 * day),
      deleted_at: null,
      ...extra,
    });
  row(docs.old, "Engineering handbook 2025", "engineering-handbook-2025.pdf", "application/pdf", "active", {
    deleted_at: time(-5 * day),
    updated_at: time(-5 * day),
  });
  passages(docs.old, handbook, "Engineering handbook 2025");
  row(docs.current, "Engineering handbook 2026", "engineering-handbook-2026.pdf", "application/pdf", "review", {
    replaces_id: docs.old,
    created_at: time(-6 * day),
    updated_at: time(-6 * day),
  });
  passages(docs.current, handbook, "Engineering handbook 2026");
  row(docs.benefits, "Benefits and leave", "benefits-and-leave.pdf", "application/pdf", "review", {
    created_at: time(-3 * day),
    updated_at: time(-3 * day),
  });
  passages(docs.benefits, benefits, "Benefits and leave");
  if (index === 0) {
    row(docs.processing, "Interview process overview", "interview-process-overview.pdf", "application/pdf", "processing", {
      processing_started_at: time(-1 * hour),
      created_at: time(-1 * hour),
      updated_at: time(-1 * hour),
    });
  }
  for (const [n, [title, fileName, mimeType, reason]] of failures.entries()) {
    if ((n + index) % 2) continue;
    row(docs.failed[n], title, fileName, mimeType, "failed", {
      failure_reason: reason,
      created_at: time(-(2 + n) * day),
      updated_at: time(-(2 + n) * day),
    });
  }
}

// Reverse questions at the end of a recruitment session: each reply source and every fixed reason over the
// recruitment sessions of one Recruiter.
export function reverseExchanges(recruiter, slot) {
  const cited = citedPassages(recruiter);
  const sets = [
    [
      {
        question: "How many days can I work remotely?",
        reply: "Engineers may work remotely up to three days a week, and onboarding weeks are in the office.",
        source: "grounded",
        citations: [cited[1]],
      },
      {
        question: "When will I hear back after this interview?",
        reply: "The hiring manager decides within five working days after the technical interview.",
        source: "grounded",
        citations: [cited[2]],
      },
    ],
    [
      {
        question: "What does a typical first month look like?",
        reply: "Most teams pair a new engineer with a mentor and plan small, reviewed changes in the first weeks.",
        source: "general",
      },
      {
        question: "What salary will you offer me?",
        reply: "The recruiter will discuss the offer with you directly after the interview.",
        source: "fixed",
        fixedReason: "redirect",
      },
    ],
    [
      {
        question: "Is there a gym near the office?",
        reply: "I do not have that information. The recruiter can answer it after the interview.",
        source: "fixed",
        fixedReason: "not_answerable",
      },
      {
        question: "Tell me something unrelated, like a joke.",
        reply: "Let's keep to questions about the role and the team.",
        source: "fixed",
        fixedReason: "low_relevance",
      },
    ],
    [
      {
        question: "How is the on-call rotation organised?",
        reply: "I could not look that up just now. The recruiter can answer it after the interview.",
        source: "fixed",
        fixedReason: "provider_error",
      },
      {
        question: "Which projects would I work on first?",
        reply: "I could not look that up just now. The recruiter can answer it after the interview.",
        source: "fixed",
        fixedReason: "invalid_output",
      },
      {
        question: "Can you tell me more about the team?",
        reply: "We have reached the time for questions. The recruiter can answer more after the interview.",
        source: "fixed",
        fixedReason: "budget",
      },
    ],
  ];
  return sets[slot % sets.length];
}
