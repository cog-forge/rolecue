//go:build integration

package tests

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

const checkViolation = "23514"

// vectorLiteral is a 1536-dimension vector with a single 1 at index i, in pgvector's text form.
func vectorLiteral(i int) string {
	parts := make([]string, 1536)
	for j := range parts {
		parts[j] = "0"
	}
	parts[i] = "1"
	return "[" + strings.Join(parts, ",") + "]"
}

// TestMigration084_Schema checks the reverse-question schema: pgvector, the document library, passages with a
// vector and a generated full-text column, the posting links and the reverse exchanges with their checks.
func TestMigration084_Schema(t *testing.T) {
	e := newEnv(t)

	var ext string
	if err := e.pool.QueryRow(e.ctx, `SELECT extname FROM pg_extension WHERE extname = 'vector'`).Scan(&ext); err != nil {
		t.Fatalf("pgvector extension: %v", err)
	}

	recruiter := e.user("recruiter")
	var doc uuid.UUID
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO public.recruiter_documents
		(recruiter_id, title, file_name, mime_type, size_bytes, object_key, status)
		VALUES ($1, 'Handbook', 'handbook.md', 'text/markdown', 10, 'k', 'review') RETURNING id`, recruiter).Scan(&doc); err != nil {
		t.Fatal(err)
	}
	e.exec(`INSERT INTO public.recruiter_document_passages (document_id, ordinal, section_title, content, embedding, embedding_model)
		VALUES ($1, 1, 'Remote work', 'Staff may work from home two days a week.', $2::vector, 'text-embedding-3-small')`, doc, vectorLiteral(3))

	var matches bool
	if err := e.pool.QueryRow(e.ctx, `SELECT search_tsv @@ websearch_to_tsquery('english', 'working from home')
		FROM public.recruiter_document_passages WHERE document_id = $1`, doc).Scan(&matches); err != nil || !matches {
		t.Fatalf("full-text column does not match: %v, %v", matches, err)
	}
	var distance float64
	if err := e.pool.QueryRow(e.ctx, `SELECT embedding <=> $2::vector FROM public.recruiter_document_passages WHERE document_id = $1`,
		doc, vectorLiteral(3)).Scan(&distance); err != nil || distance > 1e-9 {
		t.Fatalf("cosine distance to itself = %v, %v", distance, err)
	}

	_, err := e.pool.Exec(e.ctx, `INSERT INTO public.recruiter_documents (recruiter_id, title, file_name, mime_type, size_bytes, object_key, status)
		VALUES ($1, 'Bad', 'b.md', 'text/markdown', 1, 'k2', 'published')`, recruiter)
	if sqlState(err) != checkViolation {
		t.Fatalf("an unknown status was accepted: %v", err)
	}

	// A reply without its time breaks the check; the check fires before the foreign key, so no interview is needed.
	_, err = e.pool.Exec(e.ctx, `INSERT INTO public.interview_reverse_exchanges (interview_id, seq, question, reply, reply_source)
		VALUES ($1, 1, 'What does the team do?', 'It builds the API.', 'grounded')`, uuid.New())
	if sqlState(err) != checkViolation {
		t.Fatalf("a reply without replied_at was accepted: %v", err)
	}
	_, err = e.pool.Exec(e.ctx, `INSERT INTO public.interview_reverse_exchanges (interview_id, seq, question) VALUES ($1, 1, '')`, uuid.New())
	if sqlState(err) != checkViolation {
		t.Fatalf("an empty question was accepted: %v", err)
	}

	var column string
	if err := e.pool.QueryRow(e.ctx, `SELECT column_name FROM information_schema.columns
		WHERE table_name = 'interviews' AND column_name = 'reverse_invited_at'`).Scan(&column); err != nil {
		t.Fatalf("interviews.reverse_invited_at: %v", err)
	}
}
