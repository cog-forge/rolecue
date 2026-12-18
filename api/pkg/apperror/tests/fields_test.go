package tests

import (
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func detailsJSON(t *testing.T, err *apperror.AppError) string {
	t.Helper()
	raw, marshalErr := json.Marshal(err.Details)
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	return string(raw)
}

func TestInvalidNamesFields(t *testing.T) {
	err := apperror.Invalid("title is required; requirement 3 is too long",
		apperror.Field("title", apperror.ReasonRequired),
		apperror.TooLong("requirements", 200).At(2),
	)
	if err.Code != apperror.CodeValidation || err.Message != "title is required; requirement 3 is too long" {
		t.Fatalf("code or message lost: %+v", err)
	}
	want := `{"fields":[` +
		`{"field":"title","reason":"required"},` +
		`{"field":"requirements","index":2,"reason":"too_long","params":{"max":200}}]}`
	if got := detailsJSON(t, err); got != want {
		t.Fatalf("details =\n%s\nwant\n%s", got, want)
	}
}

// A client released before "fields" reads only the top-level field; new errors must not send one, or that
// client would place the message on a field its form may not show and drop its banner.
func TestNewErrorsSendNoTopLevelField(t *testing.T) {
	for _, err := range []*apperror.AppError{
		apperror.Invalid("m", apperror.OutOfRange("interview_duration", 1, 180)),
		apperror.New(apperror.CodeQuestionContentLength, "m").WithFields(apperror.TooLong("content", 1000)),
	} {
		var raw map[string]any
		if e := json.Unmarshal([]byte(detailsJSON(t, err)), &raw); e != nil {
			t.Fatal(e)
		}
		for _, key := range []string{"field", "index", "reason", "params"} {
			if _, ok := raw[key]; ok {
				t.Fatalf("details carry top-level %q: %v", key, raw)
			}
		}
	}
}

func TestWithSingleFieldKeepsTheLegacyShape(t *testing.T) {
	err := apperror.New(apperror.CodeJobPostingInputInvalid, "m").
		WithSingleField(apperror.Field("requirements", "contact").At(1))
	want := `{"field":"requirements","index":1,"reason":"contact","fields":[{"field":"requirements","index":1,"reason":"contact"}]}`
	if got := detailsJSON(t, err); got != want {
		t.Fatalf("details = %s", got)
	}
}

func TestWithFieldsKeepsFeatureCode(t *testing.T) {
	shared := apperror.New(apperror.CodeQuestionContentLength, "content must contain 1 to 1000 characters")
	err := shared.WithFields(apperror.TooLong("content", 1000))
	if err.Code != apperror.CodeQuestionContentLength {
		t.Fatalf("code = %s", err.Code)
	}
	if shared.Details != nil {
		t.Fatal("WithFields changed the shared error")
	}
	if got, want := detailsJSON(t, err), `{"fields":[{"field":"content","reason":"too_long","params":{"max":1000}}]}`; got != want {
		t.Fatalf("details = %s", got)
	}
}

func TestWithFieldsWithoutIssues(t *testing.T) {
	if err := apperror.Invalid("bad input"); err.Details != nil {
		t.Fatalf("details without issues = %#v", err.Details)
	}
	var nilErr *apperror.AppError
	if nilErr.WithFields(apperror.Field("x", apperror.ReasonInvalid)) != nil {
		t.Fatal("nil receiver must stay nil")
	}
}

func TestAtDoesNotShareIndex(t *testing.T) {
	base := apperror.Field("requirements", apperror.ReasonDuplicate)
	first, second := base.At(1), base.At(4)
	if base.Index != nil || *first.Index != 1 || *second.Index != 4 {
		t.Fatalf("index shared between issues: %v %v %v", base.Index, first.Index, second.Index)
	}
}

func TestFieldsOf(t *testing.T) {
	err := fmt.Errorf("service: %w", apperror.Invalid("m", apperror.TooLong("content", 1000)))
	got := apperror.FieldsOf(err)
	if len(got) != 1 || got[0].Field != "content" || got[0].Reason != apperror.ReasonTooLong {
		t.Fatalf("FieldsOf = %+v", got)
	}
	if apperror.FieldsOf(apperror.New(apperror.CodeValidation, "m")) != nil || apperror.FieldsOf(errors.New("x")) != nil {
		t.Fatal("FieldsOf found fields in an error without them")
	}
}
