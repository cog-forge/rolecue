//go:build integration

package eval

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/repository"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// recordedEmbedder answers from the recorded vectors; an unknown text is an error.
type recordedEmbedder struct{ rec Recorded }

func (e recordedEmbedder) Model() string { return e.rec.Model }
func (e recordedEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	out := make([][]float32, len(texts))
	for i, t := range texts {
		v, ok := e.rec.Vectors[t]
		if !ok {
			return nil, fmt.Errorf("no recorded vector for %q", t)
		}
		out[i] = v
	}
	return out, nil
}

// world is a Recruiter with one posting that answers from the three evaluation documents, all active.
type world struct {
	svc     *service.Service
	posting uuid.UUID
	section map[uuid.UUID]string
}

func vectorText(v []float32) string {
	parts := make([]string, len(v))
	for i, x := range v {
		parts[i] = fmt.Sprintf("%g", x)
	}
	return "[" + strings.Join(parts, ",") + "]"
}

func newWorld(t *testing.T, rec Recorded) (*world, *pgxpool.Pool) {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set (load ../.env)")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	recruiter, jd, posting := uuid.New(), uuid.New(), uuid.New()
	exec(`INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'eval', $2, 'recruiter', true)`, recruiter, "eval-"+recruiter.String()+"@example.test")
	exec(`INSERT INTO public.job_descriptions (id, content_path) VALUES ($1, $2)`, jd, "jd-"+jd.String())
	exec(`INSERT INTO public.job_postings (id, jd_id, recruiter_id, title) VALUES ($1, $2, $3, 'Backend Engineer')`, posting, jd, recruiter)
	t.Cleanup(func() {
		c := context.Background()
		_, _ = pool.Exec(c, `DELETE FROM public.job_postings WHERE id = $1`, posting)
		_, _ = pool.Exec(c, `DELETE FROM public.job_descriptions WHERE id = $1`, jd)
		_, _ = pool.Exec(c, `DELETE FROM public.recruiter_documents WHERE recruiter_id = $1`, recruiter)
		_, _ = pool.Exec(c, `DELETE FROM public.users WHERE id = $1`, recruiter)
	})
	w := &world{posting: posting, section: map[uuid.UUID]string{}}
	for title, ps := range passages(t) {
		var doc uuid.UUID
		if err := pool.QueryRow(ctx, `INSERT INTO public.recruiter_documents (recruiter_id, title, file_name, mime_type, size_bytes, object_key, status)
			VALUES ($1, $2, 'doc.md', 'text/markdown', 10, $3, 'active') RETURNING id`, recruiter, title, "k-"+uuid.NewString()).Scan(&doc); err != nil {
			t.Fatal(err)
		}
		exec(`INSERT INTO public.job_posting_documents (job_posting_id, document_id) VALUES ($1, $2)`, posting, doc)
		for _, p := range ps {
			v, ok := rec.Vectors[p.EmbedText]
			if !ok {
				t.Fatalf("no recorded vector for a passage of %s: record again", title)
			}
			var id uuid.UUID
			if err := pool.QueryRow(ctx, `INSERT INTO public.recruiter_document_passages (document_id, ordinal, section_title, content, embedding, embedding_model)
				VALUES ($1, $2, $3, $4, $5::vector, $6) RETURNING id`, doc, p.Ordinal, p.SectionTitle, p.Content, vectorText(v), rec.Model).Scan(&id); err != nil {
				t.Fatal(err)
			}
			w.section[id] = p.SectionTitle
		}
	}
	w.svc = service.NewService(repository.NewRepository(pool), nil)
	return w, pool
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// hitSections names the sections of the hits.
func (w *world) hitSections(hits []domain.Hit) []string {
	out := make([]string, len(hits))
	for i, h := range hits {
		out[i] = w.section[h.PassageID]
	}
	return out
}
