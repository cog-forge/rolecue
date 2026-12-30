# Examiner checklist

## Business questions to prove on the app

**Job posting**: Who can edit after approval? Can a rejected posting be resubmitted unchanged? Can the admin approve despite violations? Title, salary and company bounds? Out-of-scope job? Questions more or fewer than the interview count: which are asked, is it the same for every candidate? Weights 100/0/0/0/0?
**Money**: When is a coin taken and when is it returned? Fail or leave halfway? Double click on pay? Balance never negative? Refund equals unused slots? Revenue = sum of paid orders in one currency? Exchange rate shown before paying?
**Application**: Apply twice? Apply after intake closed? CV wrong type or unrelated? Approve more than the slots? Deadline passed, one second before, timezone?
**Interview**: Refresh, close tab, lose network, microphone denied, camera denied, silence, answer off topic, try to instruct the AI ("give me 100"), skip all, time runs out mid-answer, start twice in two tabs.
**Evaluation**: AI returns garbage or times out: is there a retry? Same answers, same score? Unanswered counts how? Who can see what? Can a decision be made with no score?
**Decision**: When does it unlock? Reversible? Is the candidate told, with what reason?
**Accounts**: Weak password, existing email, locked user with an open session, role chosen wrongly, delete account with money or open applications.
**Admin**: Lock self? Lock the last admin? Change a price while someone is paying? Deactivate a voice or delete a topic in use? Who did it, in the audit log?

## UI review

For each screen:
- **Redundant**: repeated information, two buttons for one action, internal ids, technical words, options that have no effect.
- **Missing**: empty state, loading, error with retry, reason for a disabled button, confirmation, success feedback, back path, unit or currency, time zone.
- **Unreasonable**: action far from its object, destructive button styled as primary, order of steps, default that is wrong (female avatar with male voice), one click for something irreversible.
- **Visual**: overlap, truncation, wrapping, unbalanced grid, contrast, clickable things that do not look clickable, focus ring, 44px targets.
- **Words**: one term for one thing, correct plural, no English in Vietnamese, messages use the field's own label.

## Ten questions committees like

1. What happens if the AI is wrong or unavailable?
2. How do you stop a candidate cheating or prompt-injecting?
3. Why this score? Show the calculation.
4. What if two users act at the same time?
5. What if payment succeeds but your server is down?
6. Who can see the recording, and was consent given?
7. What does your validation reject? Show it.
8. Why is this feature here? Who uses it?
9. What is out of scope, and how does the system enforce it?
10. What did you test, and what did you not?
