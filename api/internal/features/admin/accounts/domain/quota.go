package domain

import (
	"time"

	"github.com/google/uuid"
)

type QuotaInput struct {
	Key    string `json:"key"`
	Value  int32  `json:"value"`
	Reason string `json:"reason"`
}

type Decision struct {
	Approve *bool  `json:"approve" binding:"required"`
	Value   int32  `json:"value"`
	Note    string `json:"note"`
}

type QuotaRequest struct {
	ID        uuid.UUID `json:"id"`
	Key       string    `json:"key"`
	Email     string    `json:"email,omitempty"`
	Current   int32     `json:"current"`
	Requested int32     `json:"requested"`
	Reason    string    `json:"reason"`
	Created   time.Time `json:"created"`
	Status    string    `json:"status"`
	Approved  *int32    `json:"approved,omitempty"`
	Note      string    `json:"note"`
}

type QuotaList struct {
	Limits   map[string]int32 `json:"limits,omitempty"`
	Requests []QuotaRequest   `json:"requests"`
}
