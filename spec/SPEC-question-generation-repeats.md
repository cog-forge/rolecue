# Posting question generation: avoiding repeated questions

Applies to `POST /job-postings/:id/questions/generate` when the posting already has questions. The first
generation of a posting and practice banks are unchanged.

## Problem

Generating more questions several times produced questions that test the same concept in different words
(two "Docker Compose with PostgreSQL" questions, several on API versioning). Every stored question was sent to
the model with only "do not repeat or reword", and the model chose by itself which requirements to write about.

## Rules

1. **Code chooses what to write about.** Requirements are ordered by how many stored questions are about them,
   fewest first; required ones win a tie. The first `count` names are sent as the focus of this call. A question
   is about a requirement when it uses at least half of the informative words of the requirement's name.
2. **The prompt only carries related questions.** Of the stored questions, only those about a focus requirement
   are sent, at most 30, newest kept. Prompt size does not grow with the bank.
3. **Same concept is a repeat.** The instruction says so, even when the wording differs.
4. **The filter still sees everything.** Exact and near-duplicate validation (KAN-384, Jaccard 0.7) compares
   each new question with every stored one, in code.

Code: `api/internal/features/questionbank/service/focus.go`, `provider/eino.go`.

## Limits

- Rules 1 to 3 guide the model; they do not guarantee it. A local run of three batches (30 questions) left one
  close pair, two questions on REST API design.
- Matching a question to a requirement is by words, so a question that names the concept differently is not
  counted for it.
- A posting holds at most 100 questions, so no vector search is needed here. If repeats remain a problem, the
  next step is comparing embeddings of the new question with the stored ones; the repository already has
  embedding configuration (KAN-416), which is off without an Azure Foundry deployment.
