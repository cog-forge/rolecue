---
title: A tested fix never runs in the app, so the same bug is reported again
date: 2027-01-01
category: workflow-issues
problem_type: workflow_issue
component: bug-fixing pipeline
tags: [verification, regression, discord-bugs]
---

# What happened
PR #317 marked bugs DONE with passing unit tests. Two fixes never ran in the app:
- the question scope check was on `Add`/`Update`, while the handler calls `WriteQuestion`;
- lenient AI grading was unreachable on the legacy `LLM_*` route (`ai/tasks.go` returns early).

# Why
The tests called the changed function directly. Nobody ran the report's own steps against the running app.

# Rule
Reproduce on the running app before the fix, repeat the same steps after it, and trace which function and which
AI route the request really uses. `reply-done.mjs` now refuses DONE without that record.
