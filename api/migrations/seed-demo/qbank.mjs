import { createHash } from "node:crypto";
import { id, day } from "./core.mjs";

export function canonicalizeQuestion(raw) {
  let s = raw.toLowerCase().trim().replace(/\s+/g, " ");
  for (;;) {
    const prev = s;
    while (
      s.length >= 2 &&
      ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'")))
    ) {
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/[?.!:;\s]+$/, "").trim();
    if (s === prev) break;
  }
  return s;
}

export function normalizedQuestionHash(raw) {
  return createHash("sha256").update(canonicalizeQuestion(raw)).digest("hex");
}

export function questionSearchTokens(raw) {
  const stop = new Set(
    `a an the and or but nor of in on at to for from by with without into onto over under
    about as than then so if else is are was were be been being am do does did done doing have has had having
    can could will would shall should may might must i you your yours we our they their them it its this that
    these those there here what which who whom whose how why when where while me my some any each every all
    both either neither not no yes vs versus between among use uses using used instead rather prefer
    explain describe describes difference differences different differ differs compare comparing tell walk
    through give example examples choose pick decide approach way ways situation situations scenario
    scenarios case cases would like good better best typical typically usually common commonly`
      .trim()
      .split(/\s+/),
  );
  const tokens = new Set();
  for (const word of raw.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!word || stop.has(word)) continue;
    tokens.add(word.slice(0, 6));
  }
  return [...tokens].sort();
}

export const reusableBankTemplates = [
  ["How do goroutines and channels coordinate cancellation in Go services?", ["go", "concurrency"], "senior", "medium", "Propagate context.Context down call stacks, select on ctx.Done(), and close channels from the sender side to prevent leaks."],
  ["How does PostgreSQL MVCC handle concurrent reads and writes without read locks?", ["postgresql", "databases"], "senior", "hard", "Each tuple stores xmin/xmax transaction metadata so readers inspect consistent snapshots while writers append new row versions."],
  ["When should you choose a composite B-tree index over separate single-column indexes?", ["sql", "indexing"], "mid", "medium", "Use a composite index when queries filter by the leading prefix columns together; column order follows equality before range predicates."],
  ["How do you diagnose and fix an N+1 query bottleneck in a REST API?", ["backend", "performance"], "mid", "easy", "Inspect query logs or tracing spans, then replace per-row loops with batched IN/ANY queries or explicit joins."],
  ["What trade-offs come with optimistic concurrency control versus pessimistic row locking?", ["databases", "architecture"], "senior", "medium", "Optimistic locking avoids holding DB locks across network round trips but requires retry handling on stale token conflicts."],
  ["How do you design idempotent webhook handlers for third-party payment providers?", ["payments", "reliability"], "senior", "hard", "Verify HMAC signatures, persist a unique provider event key in the same transaction as the state change, and return 200 on replays."],
  ["Explain how React Server Components differ from Client Components in Next.js App Router.", ["react", "nextjs"], "mid", "medium", "Server Components execute only on the server with zero client bundle overhead, while Client Components hydrate for browser interactivity."],
  ["How do you prevent stale closures and race conditions in asynchronous React data fetching?", ["react", "typescript"], "mid", "medium", "Use TanStack Query with structured query keys or AbortController cleanup inside effects so outdated responses never overwrite fresh state."],
  ["What causes Cumulative Layout Shift (CLS) and how do you eliminate it?", ["frontend", "web performance"], "junior", "easy", "Reserve explicit width/height or aspect-ratio boxes for media and avoid injecting banners above already-painted content."],
  ["How does HTTP-only cookie authentication protect against XSS compared to localStorage tokens?", ["security", "auth"], "mid", "medium", "HttpOnly cookies cannot be read by JavaScript, reducing token exfiltration risk, though CSRF defenses like SameSite and Origin checks are required."],
  ["How do you safely handle untrusted user text passed into an LLM prompt?", ["ai", "security"], "senior", "hard", "Sanitize invisible characters, fence untrusted data separately from system instructions, and validate model outputs strictly on the server."],
  ["How would you structure rate limiting to protect expensive API endpoints from abuse?", ["backend", "security"], "mid", "medium", "Layer per-IP and per-user token-bucket limiters ahead of heavy work, and enforce separate daily quotas for metered external APIs."],
  ["What is the difference between L4 and L7 load balancing in production deployments?", ["infrastructure", "networking"], "mid", "easy", "L4 routes by IP/port TCP packets with minimal latency, while L7 inspects HTTP paths, headers, and cookies for smarter routing."],
  ["How do you design a zero-downtime PostgreSQL schema migration for a busy table?", ["postgresql", "devops"], "lead", "hard", "Use expand-and-contract steps: add nullable columns, backfill in batches, create indexes CONCURRENTLY, then enforce constraints NOT VALID and validate."],
  ["How do you prevent deadlocks when multiple transactions lock overlapping rows?", ["postgresql", "concurrency"], "lead", "hard", "Establish a global deterministic lock hierarchy across tables and order multi-row locks by primary key ID."],
  ["Compare cache-aside, write-through, and write-behind caching patterns.", ["caching", "system design"], "senior", "medium", "Cache-aside loads on miss with simple failure modes; write-through keeps cache warm synchronously; write-behind batches writes asynchronously."],
  ["How do you test React forms with accessible error states using Testing Library?", ["testing", "frontend"], "junior", "easy", "Query inputs by label and role, trigger validation via userEvent, and assert aria-invalid plus linked alert/error messages."],
  ["Explain the differences between TypeScript unknown, any, and never types.", ["typescript", "frontend"], "junior", "easy", "unknown forces runtime narrowing before use, any disables type checking, and never represents impossible values for exhaustive checks."],
  ["How does Go's escape analysis decide whether a variable lives on the stack or heap?", ["go", "performance"], "senior", "hard", "Values whose addresses outlive their stack frame or whose sizes are dynamic escape to the heap, increasing GC pressure."],
  ["How would you design a circuit breaker and retry policy for flaky upstream APIs?", ["reliability", "distributed systems"], "lead", "hard", "Apply bounded exponential backoff with jitter only on transient errors, and open the circuit when failure rates cross a threshold."],
  ["How do you ensure deterministic pagination when rows are being inserted or updated?", ["backend", "sql"], "mid", "medium", "Add a unique tie-breaker column such as id DESC to ORDER BY, or prefer keyset pagination for large mutable feeds."],
  ["What accessibility checks are mandatory for modal dialogs in web applications?", ["accessibility", "frontend"], "junior", "easy", "Trap keyboard focus inside the dialog, support Escape to close, set aria-modal and labelledby, and restore focus to the trigger on close."],
  ["How do you debug memory leaks in a long-running Node.js or Go service?", ["observability", "performance"], "senior", "medium", "Capture periodic heap profiles (pprof or V8 heap snapshots), compare retained object diffs, and inspect unbounded caches or leaked goroutines."],
  ["Explain C++ RAII and how smart pointers prevent resource leaks.", ["c++", "memory"], "mid", "medium", "RAII ties resource lifetime to object scope so destructors release handles deterministically; unique_ptr enforces single ownership."],
  ["How does garbage collection tuning differ between throughput and low-latency services?", ["runtime", "performance"], "lead", "hard", "Low-latency services minimize stop-the-world pause durations via concurrent marking and lower allocation rates, trading some CPU overhead."],
  ["How would you audit and minimize external API costs in an AI-assisted SaaS product?", ["architecture", "cost governance"], "lead", "medium", "Eliminate automatic background calls, reuse deterministic local logic where possible, cap request sizes, and meter per-user daily budgets."],
];

export function reusableQuestionBankFixtures(add, recruiter, rubric, levelId, time) {
  const created = [];
  for (const [idx, [content, tags, level, difficulty, answer]] of reusableBankTemplates.entries()) {
    const qId = id("reusable-question", recruiter.id, idx);
    const isArchived = idx >= 24;
    const missingAnswer = idx === 22;
    const missingRubric = idx === 23;
    const row = {
      id: qId,
      owner_id: recruiter.id,
      source_type: idx % 3 === 0 ? "job_posting" : "manual",
      content,
      normalized_hash: normalizedQuestionHash(content),
      search_tokens: questionSearchTokens(content),
      tags,
      level_id: levelId.get(level) ?? null,
      difficulty,
      rubric_id: missingRubric ? null : rubric.id,
      expected_answer: missingAnswer ? null : answer,
      is_active: !isArchived,
      import_count: idx < 6 ? 1 : 0,
      last_imported_at: idx < 6 ? time(-2 * day) : null,
      created_at: time(-(20 - idx * 0.5) * day),
      updated_at: time(-(10 - idx * 0.2) * day),
    };
    add("reusable_questions", row);
    created.push(row);
  }
  return created;
}
