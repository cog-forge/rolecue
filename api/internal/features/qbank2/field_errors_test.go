package qbank2

import (
	"reflect"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func fieldsEqual(t *testing.T, err error, want ...apperror.FieldIssue) {
	t.Helper()
	if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, want) {
		t.Fatalf("fields = %+v, want %+v (error %v)", got, want, err)
	}
}

func TestOptionAndLabelCheckersNameTheField(t *testing.T) {
	_, err := cleanOptionName("")
	fieldsEqual(t, err, apperror.Field("name", apperror.ReasonRequired))
	_, err = cleanOptionName(strings.Repeat("n", maxOptionNameRunes+1))
	fieldsEqual(t, err, apperror.TooLong("name", maxOptionNameRunes))
	long := strings.Repeat("d", maxOptionDescRunes+1)
	_, err = cleanOptionDescription(&long)
	fieldsEqual(t, err, apperror.TooLong("description", maxOptionDescRunes))
	fieldsEqual(t, duplicateName(), apperror.Field("name", apperror.ReasonDuplicate))
	if !apperror.IsCode(duplicateName(), apperror.CodeQuestionBankLabelExists) {
		t.Fatal("duplicate name lost its code")
	}
}

// A list item is named by its index, so the form marks the right row.
func TestCleanListNamesTheItem(t *testing.T) {
	_, err := cleanList("follow_up_probes", []string{"fine", strings.Repeat("p", 201)}, 5, 200)
	fieldsEqual(t, err, apperror.TooLong("follow_up_probes", 200).At(1))
	_, err = cleanList("red_flags", make([]string, 6), 5, 200)
	fieldsEqual(t, err, apperror.FieldIssue{Field: "red_flags", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": 5}})
}

func TestCustomFieldValueNamesTheField(t *testing.T) {
	defs := []FieldDefinition{{Key: "seniority_note", Type: "number"}}
	_, err := validateCustom(defs, map[string]any{"seniority_note": "abc"})
	if !apperror.IsCode(err, apperror.CodeQuestionBankFieldInvalid) {
		t.Fatalf("error = %v", err)
	}
	fieldsEqual(t, err, apperror.Field("custom_fields.seniority_note", apperror.ReasonInvalid))
}

func TestLimitRequestReasonIsNamed(t *testing.T) {
	_, err := cleanText("  ", 3, 500, "reason", "say why")
	fieldsEqual(t, err, apperror.Field("reason", apperror.ReasonRequired))
	_, err = cleanText("ok", 3, 500, "reason", "say why")
	fieldsEqual(t, err, apperror.TooShort("reason", 3))
}

func TestLabelNameSaysWhyItWasRefused(t *testing.T) {
	_, _, err := normalizeLabelName(strings.Repeat("l", 33))
	fieldsEqual(t, err, apperror.TooLong("name", 32))
	_, _, err = normalizeLabelName("   ")
	fieldsEqual(t, err, apperror.Field("name", apperror.ReasonRequired))
}
