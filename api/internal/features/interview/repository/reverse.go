package repository

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var _ service.ReverseRepository = (*Repository)(nil)

// ReverseState reads the reverse-question phase of a session: when it was invited and its exchanges in order.
// Limit is the service's to fill.
func (r *Repository) ReverseState(ctx context.Context, id uuid.UUID) (domain.ReverseState, error) {
	invited, err := r.queries.GetReverseInvite(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ReverseState{}, domain.ErrInterviewNotFound
	}
	if err != nil {
		return domain.ReverseState{}, internal(err)
	}
	var state domain.ReverseState
	if invited.Valid {
		t := invited.Time
		state.InvitedAt = &t
	}
	rows, err := r.queries.ListReverseExchanges(ctx, id)
	if err != nil {
		return domain.ReverseState{}, internal(err)
	}
	for _, row := range rows {
		ex := domain.ReverseExchange{Seq: int(row.Seq), Question: row.Question, Reply: row.Reply}
		if row.ReplySource != nil {
			ex.Source = *row.ReplySource
		}
		if row.FixedReason != nil {
			ex.FixedReason = *row.FixedReason
		}
		if len(row.Citations) > 0 {
			if err := json.Unmarshal(row.Citations, &ex.Citations); err != nil {
				return domain.ReverseState{}, internal(err)
			}
		}
		state.Exchanges = append(state.Exchanges, ex)
	}
	return state, nil
}

// InviteReverse freezes the invite once and returns when it was first frozen.
func (r *Repository) InviteReverse(ctx context.Context, id uuid.UUID) (time.Time, error) {
	at, err := r.queries.InviteReverse(ctx, id)
	if err != nil {
		return time.Time{}, internal(err)
	}
	return at.Time, nil
}

// InsertReverseQuestion stores a question once; false means the exchange already existed.
func (r *Repository) InsertReverseQuestion(ctx context.Context, id uuid.UUID, seq int, question string) (bool, error) {
	n, err := r.queries.InsertReverseQuestion(ctx, InsertReverseQuestionParams{InterviewID: id, Seq: int32(seq), Question: question})
	if err != nil {
		return false, internal(err)
	}
	return n == 1, nil
}

// SetReverseReply freezes the reply of an exchange once; false means another writer froze it first.
func (r *Repository) SetReverseReply(ctx context.Context, id uuid.UUID, seq int, reply service.ReverseReply) (bool, error) {
	citations := reply.Citations
	if citations == nil {
		citations = []uuid.UUID{}
	}
	data, err := json.Marshal(citations)
	if err != nil {
		return false, internal(err)
	}
	params := SetReverseReplyParams{Reply: &reply.Text, ReplySource: &reply.Source, Citations: data, InterviewID: id, Seq: int32(seq)}
	if reply.FixedReason != "" {
		params.FixedReason = &reply.FixedReason
	}
	n, err := r.queries.SetReverseReply(ctx, params)
	if err != nil {
		return false, internal(err)
	}
	return n == 1, nil
}

// ReverseContext is what a reply needs: the posting of a recruitment session (nil in practice) and the role title.
func (r *Repository) ReverseContext(ctx context.Context, id uuid.UUID) (*uuid.UUID, string, error) {
	row, err := r.queries.GetReverseContext(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", domain.ErrInterviewNotFound
	}
	if err != nil {
		return nil, "", internal(err)
	}
	return row.JobPostingID, row.RoleTitle, nil
}
