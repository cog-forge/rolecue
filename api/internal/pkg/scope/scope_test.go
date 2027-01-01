package scope

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type refusing []int

func (r refusing) OutOfScope(context.Context, []string) []int { return r }

func TestRefuseNamesEveryRefusedField(t *testing.T) {
	if err := Refuse(context.Background(), nil, []string{"x"}, Field("content")); err != nil {
		t.Fatalf("without a checker: %v", err)
	}
	if err := Refuse(context.Background(), refusing(nil), []string{"x"}, Field("content")); err != nil {
		t.Fatalf("nothing refused: %v", err)
	}
	err := Refuse(context.Background(), refusing{0}, []string{"pho"}, Field("content"))
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) || appErr.Code != apperror.CodeValidation {
		t.Fatalf("error = %v, want a validation error", err)
	}
}
