package service

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Each refused input names the request field (and list item) it refers to, so the form shows the problem
// under that field instead of a generic banner.
func TestCreateNamesTheRefusedField(t *testing.T) {
	for _, tt := range []struct {
		name   string
		change func(*domain.CreateInput)
		code   apperror.Code
		want   apperror.FieldIssue
	}{
		{"title over the limit", func(in *domain.CreateInput) { in.Title = strings.Repeat("t", maxTitleLength+1) },
			apperror.CodeValidation, apperror.TooLong("title", maxTitleLength)},
		{"blank title", func(in *domain.CreateInput) { in.Title = "  " },
			apperror.CodeValidation, apperror.Field("title", apperror.ReasonRequired)},
		{"no requirements", func(in *domain.CreateInput) { in.Requirements = nil },
			apperror.CodeValidation, apperror.FieldIssue{Field: "requirements", Reason: apperror.ReasonTooFew, Params: map[string]int{"min": 1}}},
		{"second requirement over the limit", func(in *domain.CreateInput) { in.Requirements[1].Name = strings.Repeat("p", maxNameLength+1) },
			apperror.CodeValidation, apperror.TooLong("requirements", maxNameLength).At(1)},
		{"repeated requirement", func(in *domain.CreateInput) { in.Requirements[1] = in.Requirements[0] },
			apperror.CodeValidation, apperror.Field("requirements", apperror.ReasonDuplicate).At(1)},
		{"location over the limit", func(in *domain.CreateInput) { in.Location = ptr(strings.Repeat("l", maxDetailLength+1)) },
			apperror.CodeValidation, apperror.TooLong("location", maxDetailLength)},
		{"refinement note over the limit", func(in *domain.CreateInput) { in.RefinementNote = strings.Repeat("n", maxRefinementNote+1) },
			apperror.CodeValidation, apperror.TooLong("refinement_note", maxRefinementNote)},
		{"unknown currency", func(in *domain.CreateInput) { in.SalaryCurrency = "EUR" },
			apperror.CodeValidation, apperror.Field("salary_currency", apperror.ReasonInvalid)},
		{"VND currency rejected", func(in *domain.CreateInput) { in.SalaryCurrency = "VND" },
			apperror.CodeValidation, apperror.Field("salary_currency", apperror.ReasonInvalid)},
		{"currency in lower case", func(in *domain.CreateInput) { in.SalaryCurrency = "usd" },
			apperror.CodeValidation, apperror.Field("salary_currency", apperror.ReasonInvalid)},
		{"negative maximum salary", func(in *domain.CreateInput) { in.SalaryMax = ptr(int32(-1)) },
			apperror.CodeJobPostingSalaryInvalid, apperror.Field("salary_max", apperror.ReasonOutOfRange)},
		{"salary range reversed", func(in *domain.CreateInput) { in.SalaryMin, in.SalaryMax = ptr(int32(9)), ptr(int32(1)) },
			apperror.CodeJobPostingSalaryOrder, apperror.Field("salary_max", apperror.ReasonOutOfRange)},
		{"interview too long", func(in *domain.CreateInput) {
			in.InterviewDuration = ptr(int32(domain.MaxInterviewDurationMinutes + 1))
		},
			apperror.CodeJobPostingInterviewDuration, apperror.OutOfRange("interview_duration", 1, domain.MaxInterviewDurationMinutes)},
		{"early stop out of range", func(in *domain.CreateInput) { in.EarlyStopRun = ptr(int32(0)) },
			apperror.CodeJobPostingEarlyStopRun, apperror.OutOfRange("early_stop_run", 1, domain.MaxQuestionBankSize)},
		{"no interviewer", func(in *domain.CreateInput) { in.RequiredAvatarID = uuid.Nil },
			apperror.CodeValidation, apperror.Field("required_avatar_id", apperror.ReasonRequired)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			in := validCreate(uuid.NewString())
			tt.change(&in)
			_, err := newService(t, &fakeRepository{}, newStore()).Create(context.Background(), uuid.New(), "recruiter", in)
			assertCode(t, err, tt.code)
			assertFieldIssues(t, err, tt.want)
		})
	}
}

// Every missing salary field is named at once, so the form marks them all.
func TestCreateNamesEveryMissingSalaryField(t *testing.T) {
	required := func(fields ...string) (issues []apperror.FieldIssue) {
		for _, field := range fields {
			issues = append(issues, apperror.Field(field, apperror.ReasonRequired))
		}
		return issues
	}
	for _, tt := range []struct {
		name   string
		change func(*domain.CreateInput)
		want   []apperror.FieldIssue
	}{
		{"all", func(in *domain.CreateInput) { in.SalaryMin, in.SalaryMax = nil, nil },
			required("salary_min", "salary_max")},
		{"minimum", func(in *domain.CreateInput) { in.SalaryMin = nil }, required("salary_min")},
		{"maximum", func(in *domain.CreateInput) { in.SalaryMax = nil }, required("salary_max")},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo, in := &fakeRepository{}, validCreate(uuid.NewString())
			tt.change(&in)
			_, err := newService(t, repo, newStore()).Create(context.Background(), uuid.New(), "recruiter", in)
			assertCode(t, err, apperror.CodeValidation)
			assertFieldIssues(t, err, tt.want...)
			if repo.createCalls != 0 {
				t.Fatal("a posting without a salary reached the repository")
			}
		})
	}
}

// The salary of a posting can change but not be cleared.
func TestPatchRefusesToClearTheSalary(t *testing.T) {
	_, err := validatePatch(domain.Edit{
		SalaryMin: domain.Int32Change{Present: true}, SalaryMax: domain.Int32Change{Present: true},
		SalaryCurrency: domain.StringChange{Present: true},
	})
	assertCode(t, err, apperror.CodeValidation)
	assertFieldIssues(t, err, apperror.Field("salary_min", apperror.ReasonRequired),
		apperror.Field("salary_max", apperror.ReasonRequired), apperror.Field("salary_currency", apperror.ReasonRequired))

	_, err = validatePatch(domain.Edit{SalaryCurrency: domain.StringChange{Present: true, Value: ptr("EUR")}})
	assertCode(t, err, apperror.CodeValidation)
	assertFieldIssues(t, err, apperror.Field("salary_currency", apperror.ReasonInvalid))

	_, err = validatePatch(domain.Edit{SalaryCurrency: domain.StringChange{Present: true, Value: ptr("VND")}})
	assertCode(t, err, apperror.CodeValidation)
	assertFieldIssues(t, err, apperror.Field("salary_currency", apperror.ReasonInvalid))

	for name, edit := range map[string]domain.Edit{
		"currency": {SalaryCurrency: domain.StringChange{Present: true, Value: ptr(domain.CurrencyUSD)}},
		"free job": {SalaryMin: domain.Int32Change{Present: true, Value: ptr(int32(0))}},
		// An older posting without a salary keeps its other fields editable.
		"no salary field": {Title: domain.StringChange{Present: true, Value: ptr("Backend Engineer")}},
	} {
		if _, err := validatePatch(edit); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestPatchNamesTheRefusedField(t *testing.T) {
	var edit domain.Edit
	edit.Title.Present = true
	edit.Title.Value = ptr(strings.Repeat("t", maxTitleLength+1))
	_, err := validatePatch(edit)
	assertFieldIssues(t, err, apperror.TooLong("title", maxTitleLength))
}

func assertFieldIssues(t *testing.T, err error, want ...apperror.FieldIssue) {
	t.Helper()
	// DeepEqual compares the index values, not the pointers.
	if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, want) {
		t.Fatalf("fields = %+v, want %+v (error %v)", got, want, err)
	}
}
