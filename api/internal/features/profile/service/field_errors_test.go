package service

import (
	"reflect"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/profile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// One save can refuse several fields; the error names all of them, in form order.
func TestValidatePatchNamesEveryRefusedField(t *testing.T) {
	p := domain.Patch{
		FullName:       change(strings.Repeat("n", 101)),
		CompanyName:    change(strings.Repeat("c", 201)),
		CompanyWebsite: change("http://example.com"),
	}
	err := validatePatch(&p, "recruiter", nil)
	if !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("error = %v", err)
	}
	want := []apperror.FieldIssue{
		apperror.TooLong("full_name", 100),
		apperror.TooLong("company_name", 200),
		apperror.Field("company_website", ReasonHTTPSURL),
	}
	if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, want) {
		t.Fatalf("fields = %+v, want %+v", got, want)
	}
}

func TestValidateOnboardingNamesEveryMissingField(t *testing.T) {
	current := domain.Profile{Role: "recruiter", OnboardingRoleSelected: true}
	err := validateOnboarding(current, domain.Patch{FullName: change("Bao")})
	want := []apperror.FieldIssue{
		apperror.Field("company_name", apperror.ReasonRequired),
		apperror.Field("company_website", apperror.ReasonRequired),
	}
	if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, want) {
		t.Fatalf("fields = %+v, want %+v", got, want)
	}
}
