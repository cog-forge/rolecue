package domain

import (
	"encoding/json"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// The storage key of a model never leaves the service: not in the avatar DTOs, whichever way they are encoded.
func TestAvatarDTOsNeverCarryTheStorageKey(t *testing.T) {
	const key = "avatars/secret-object-key.vrm"
	stored := StoredAvatar{Avatar: Avatar{ID: uuid.New(), Name: "Alex"}, ModelPath: key}
	for name, value := range map[string]any{"stored": stored, "detail": AvatarDetail{Avatar: stored.Avatar}, "avatar": stored.Avatar} {
		raw, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(raw), key) || strings.Contains(string(raw), "model_path") || strings.Contains(string(raw), "asset_id") {
			t.Fatalf("%s DTO leaks storage data: %s", name, raw)
		}
	}
}

// A refused name is reported as the name field with its reason, so the form marks it.
func TestCreateAvatarInputNamesTheRefusedField(t *testing.T) {
	for name, want := range map[string]apperror.FieldIssue{
		"  ":                     apperror.Field("name", apperror.ReasonRequired),
		"a\x00b":                 apperror.Field("name", apperror.ReasonInvalid),
		strings.Repeat("p", 101): apperror.TooLong("name", 100),
	} {
		in := CreateAvatarInput{Name: name}
		err := in.Validate()
		if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, []apperror.FieldIssue{want}) {
			t.Fatalf("fields = %+v, want %+v (error %v)", got, want, err)
		}
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Fatalf("code changed: %v", err)
		}
	}
	in := CreateAvatarInput{Name: " Mia "}
	if err := in.Validate(); err != nil || in.Name != "Mia" {
		t.Fatalf("a valid name was refused or not trimmed: %q %v", in.Name, err)
	}
}

func TestVRMCompleteInputNamesTheConfirmationWithTheOtherFields(t *testing.T) {
	in := VRMCompleteInput{CreateAvatarInput: CreateAvatarInput{Name: " "}}
	fields := apperror.FieldsOf(in.Validate())
	if len(fields) != 2 || fields[0].Field != "name" || fields[1].Field != "rights_confirmed" || fields[1].Reason != apperror.ReasonRequired {
		t.Fatalf("fields = %+v; want name and rights_confirmed together", fields)
	}
	in = VRMCompleteInput{CreateAvatarInput: CreateAvatarInput{Name: "Mia"}, RightsConfirmed: true}
	if err := in.Validate(); err != nil {
		t.Fatalf("a confirmed, valid input was refused: %v", err)
	}
}
