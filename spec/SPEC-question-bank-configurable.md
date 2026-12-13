# SPEC: Configurable Question Bank (statuses, difficulty, types, seniority, reasons, preferences)

Owner rule: everything about a question is configurable by the account, like a real SaaS. Nothing about a question
is a hard-coded list any more. This extends `SPEC-question-bank-v2`.

## 1. What an account can configure

| Area | What it can do | Where |
|---|---|---|
| **Status** | Rename and recolour the built-in `Draft`, `Ready`, `Archived`. Add its own (for example `In review`). Reorder. Delete a custom one and choose where its questions go. | Settings, Statuses |
| **Difficulty** | Rename, recolour, describe, hide and reorder `Easy`, `Medium`, `Hard`. Add its own (for example `Expert`). Delete custom values. | Settings, Difficulty |
| **Question type** | Same, for the six built-in types. Add `Case study`, `Live coding`, and so on. | Settings, Question types |
| **Seniority** | Same, for the five system levels (a rename only changes what that account sees). Add private levels that never reach job postings. | Settings, Seniority |
| **Archive reasons** | Same, for the five built-in reasons. | Settings, Archive reasons |
| **New question** | Default difficulty, type, seniority, topic, labels and answer time. Mark difficulty, type, level, topic or labels as required. | Settings, New question |
| **List view** | Rows per page, default sort and direction, visible columns. Saved on the account, so it follows the user to every device. | Settings, List view |
| **Filter fields** | Which fields the filter offers, their order, and which are on screen when it opens. | Settings, Filter fields |
| Already existing | Topics (tree), labels (colour, usage), custom fields, saved pins. | Settings |

Plan limit: `qbank.max_custom_options` (starter 10, growth 30, enterprise 100, system default 10) caps the custom values of **each list**.
Admin changes it with the existing entitlement screens; usage is shown to the account.

## 2. Design decisions

1. **Questions store a stable key, never a name.** Renaming never rewrites question rows. A custom value gets a key from its name
   (`Case study` becomes `case_study`, collisions get `_2`); a custom level's key is its id.
2. **Built-in values keep their key and cannot be deleted.** They can be renamed, recoloured, described, reordered and
   hidden, and reset to the built-in look. AI classification and job-posting import still produce built-in keys, so a hidden
   built-in stays valid for them.
3. **Hidden means "not offered"**, not "gone": questions keep the value, filters on it still work, and the facet lists it
   while a question still holds it. A **status cannot be hidden** (it is a state a question is in).
4. **Custom status vs derived status.** `Draft` and `Ready` stay derived from completeness. A custom status (`status_key`)
   replaces them while it is set; `Archived` always wins; clearing returns the question to automatic. `ready_for_import`
   is still derived, so a ready question with a custom status can still be imported.
5. **Deleting a custom value** asks where its questions go (another value, or empty) and reports how many changed. For a
   status the target is another custom status or back to automatic.
6. **Tenant isolation.** Options live in `bank_options (owner_id, kind, key)`; a custom level is a `levels` row with
   `owner_id`. A level name cannot shadow a system level (a trigger enforces it, because job description extraction resolves
   levels by name). The reusable-bank `LevelExists` check accepts only system levels and the caller's own.
7. **Hidden filter fields still work** in saved filters and RQL; they are only left out of the pickers, and a hidden field with an
   active rule stays editable.
8. **Required fields** are enforced on manual create and on edits that would empty the field. Questions imported from a job
   posting or created by AI classification are not blocked (they pass through bulk-save).

## 3. Data

Migration `000072_bank_configurable_options`:

- `bank_options` (`kind` in status, difficulty, question_type, seniority, archive_reason): name, hex colour, description, position, hidden, `is_custom`.
- `levels.owner_id`, `levels.created_at`, guard trigger, per-owner unique name.
- `reusable_questions.status_key`; the `difficulty`, `question_type` and `archive_reason` CHECK lists become key-format checks.
- History trigger records `status_key` changes.
- Entitlement `qbank.max_custom_options`.
- Preferences live in `user_configs.feature_flags -> bank_prefs` (next to the pinned filter fields).

## 4. API (recruiter)

```
GET    /recruiter/question-bank/options                       all five lists with usage counts
POST   /recruiter/question-bank/options/:kind                 add a value
PATCH  /recruiter/question-bank/options/:kind/:key            rename, recolour, describe, hide (description: null clears)
PUT    /recruiter/question-bank/options/:kind/order           {keys}
POST   /recruiter/question-bank/options/:kind/:key/reset      built-in values only
DELETE /recruiter/question-bank/options/:kind/:key?replace_with=<key>
GET|PUT /recruiter/question-bank/preferences
PATCH  /recruiter/question-bank/:id/work-item                 + status_key
POST   /recruiter/question-bank/bulk/edit                     + question_type, status_key
GET    /recruiter/question-bank/fields                        + hidden, in the saved order
```

## 5. Tests

| Layer | File | Covers |
|---|---|---|
| Go unit | `qbank2/options_core_test.go` | key slugs (accents, Vietnamese, length, collisions), names, colours, merge of built-ins and overrides, ordering, reorder planning, delete replacement rules, status filter SQL, level filter, registry per account, facets, field order, preference validation (strict and lenient), required fields |
| Go unit | `reusablebank/service/option_policy_test.go` | per-account validation of difficulty and type, no policy fallback, list-query validation |
| Go integration | `qbank2/options_integration_test.go` | lifecycle, status workflow, custom values on questions, hidden built-ins, private levels and isolation, archive reasons, reorder, plan limit and usage, preferences, required fields, filter field config, per-account scoping |
| Go integration | `router/qbank2_options_http_integration_test.go`, `router/qbank2_options_route_test.go` | JSON contract end to end, route resolution next to `/:id`, role gating |
| Frontend | `tests/unit/features/recruiter/question-bank-v2/*` | value helpers, options manager (add, edit, hide, reset, delete and move, limit, errors, Vietnamese), preference panels, list tabs and bulk actions, question detail pickers, create form defaults and required fields, settings navigation, archive dialog, history, value names |

## 6. Not included (deliberate)

- AI classification still answers with the built-in difficulty and type values.
- Admin-managed global defaults for the lists (every account starts from the built-ins).
- Per-column order or width in the list; drag order of columns.
- Bulk edit of topic and seniority is unchanged.
