package service

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/google/uuid"
)

// fakeInputChecker flags every name that holds "chibao" and records what it was asked.
type fakeInputChecker struct {
	calls          int
	title, level   string
	asked          []string
	flagEverything bool
}

func (f *fakeInputChecker) Unrecognized(_ context.Context, title, seniority string, names []string) []string {
	f.calls++
	f.title, f.level, f.asked = title, seniority, append([]string(nil), names...)
	var out []string
	for _, name := range names {
		if f.flagEverything || strings.Contains(strings.ToLower(name), "chibao") {
			out = append(out, name)
		}
	}
	return out
}

func createWith(store *fakeStore, names ...string) domain.CreateInput {
	in := validCreate(store.putPDF(validText()))
	in.SeniorityLevel, in.Requirements = domain.Senior, requirementRows(names...)
	return in
}

func TestCreateReportsUnrecognizedRequirements(t *testing.T) {
	store := newStore()
	checker := &fakeInputChecker{}
	svc := newService(t, &fakeRepository{}, store)
	svc.SetInputChecker(checker)
	got, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "Go", "ChiBao", "PostgreSQL"))
	if err != nil {
		t.Fatal(err)
	}
	if got.InputWarnings == nil || strings.Join(got.InputWarnings.UnrecognizedRequirements, ",") != "ChiBao" {
		t.Fatalf("warnings = %+v", got.InputWarnings)
	}
	if checker.title != "Backend Engineer" || checker.level != "senior" || strings.Join(checker.asked, ",") != "Go,ChiBao,PostgreSQL" {
		t.Fatalf("the checker was asked %q %q %v", checker.title, checker.level, checker.asked)
	}
}

func TestCreateWithoutWarningsOmitsTheField(t *testing.T) {
	store := newStore()
	svc := newService(t, &fakeRepository{}, store)
	svc.SetInputChecker(&fakeInputChecker{})
	got, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "Go"))
	if err != nil || got.InputWarnings != nil {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
}

func TestSaveWorksWithoutAChecker(t *testing.T) {
	// Off, or no Cloudflare credentials: the provider hands the service no checker at all.
	store := newStore()
	svc := newService(t, &fakeRepository{}, store)
	got, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "ChiBao"))
	if err != nil || got.InputWarnings != nil {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
	svc.SetInputChecker(nil)
	if _, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "ChiBao")); err != nil {
		t.Fatal(err)
	}
}

func TestRefusedInputNeverReachesTheChecker(t *testing.T) {
	store := newStore()
	checker := &fakeInputChecker{}
	svc := newService(t, &fakeRepository{}, store)
	svc.SetInputChecker(checker)
	if _, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "Go", "1111")); err == nil {
		t.Fatal("a name with no letter was saved")
	}
	if checker.calls != 0 {
		t.Fatal("the model was asked about input T1 refused")
	}
}

func TestFailedSaveDoesNotAskTheChecker(t *testing.T) {
	store := newStore()
	checker := &fakeInputChecker{}
	repo := &fakeRepository{err: errBoom}
	svc := newService(t, repo, store)
	svc.SetInputChecker(checker)
	if _, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "ChiBao")); err == nil {
		t.Fatal("expected the repository error")
	}
	if checker.calls != 0 {
		t.Fatal("a failed save spent a model call")
	}
}

func requirementsPatch(names ...string) domain.Edit {
	rows := requirementRows(names...)
	return domain.Edit{Requirements: domain.RequirementsChange{Present: true, Value: &rows}}
}

func TestUpdateChecksOnlyNewNames(t *testing.T) {
	repo, store := pdfPosting(t, validText())
	repo.record.Title, repo.record.SeniorityLevel = "Backend Engineer", domain.Mid
	repo.record.Requirements = requirementRows("Go", "ChiBao")
	checker := &fakeInputChecker{}
	svc := newService(t, repo, store)
	svc.SetInputChecker(checker)
	got, err := svc.Update(context.Background(), uuid.New(), "recruiter", repo.record.ID, requirementsPatch("go", "ChiBao", "Kubernetes", "chibao ops"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(checker.asked, ",") != "Kubernetes,chibao ops" {
		t.Fatalf("asked %v, want only the names that were not saved before", checker.asked)
	}
	if got.InputWarnings == nil || strings.Join(got.InputWarnings.UnrecognizedRequirements, ",") != "chibao ops" {
		t.Fatalf("warnings = %+v", got.InputWarnings)
	}
	if checker.title != "Backend Engineer" || checker.level != "mid" {
		t.Fatalf("context = %q %q", checker.title, checker.level)
	}
}

func TestUpdateWithUnchangedRequirementsOrOtherFieldsSkipsTheChecker(t *testing.T) {
	repo, store := pdfPosting(t, validText())
	repo.record.Requirements = requirementRows("Go", "ChiBao")
	checker := &fakeInputChecker{}
	svc := newService(t, repo, store)
	svc.SetInputChecker(checker)
	id := repo.record.ID
	if _, err := svc.Update(context.Background(), uuid.New(), "recruiter", id, requirementsPatch("ChiBao", "Go")); err != nil {
		t.Fatal(err)
	}
	title := "New title"
	if got, err := svc.Update(context.Background(), uuid.New(), "recruiter", id, domain.Edit{Title: domain.StringChange{Present: true, Value: &title}}); err != nil || got.InputWarnings != nil {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
	if checker.calls != 0 {
		t.Fatalf("the checker ran %d times for a save with no new names", checker.calls)
	}
}

func TestUpdateRefusedInputNeverReachesTheRepositoryOrChecker(t *testing.T) {
	repo, store := pdfPosting(t, validText())
	checker := &fakeInputChecker{}
	svc := newService(t, repo, store)
	svc.SetInputChecker(checker)
	if _, err := svc.Update(context.Background(), uuid.New(), "recruiter", repo.record.ID, requirementsPatch("Go", "a@b.co")); err == nil {
		t.Fatal("a contact in a requirement name was saved")
	}
	if repo.updateCalls != 0 || checker.calls != 0 {
		t.Fatalf("update calls %d, checker calls %d", repo.updateCalls, checker.calls)
	}
}

func TestUpdateFailureDoesNotAskTheChecker(t *testing.T) {
	repo, store := pdfPosting(t, validText())
	repo.updateErr = domain.ErrRequirementsLocked
	checker := &fakeInputChecker{}
	svc := newService(t, repo, store)
	svc.SetInputChecker(checker)
	if _, err := svc.Update(context.Background(), uuid.New(), "recruiter", repo.record.ID, requirementsPatch("ChiBao")); err == nil {
		t.Fatal("expected the lock error")
	}
	if checker.calls != 0 {
		t.Fatal("a refused save spent a model call")
	}
}

// jdWithContacts is a valid JD that breaks rule JP-10.
func jdWithContacts() string {
	return validText() + "Send your CV to hr@saomai.example or call 0912 345 678."
}

var jdContacts = []string{"hr@saomai.example", "0912 345 678"}

// The contact check is local, so it reports with the plausibility check off.
func TestCreateReportsContactDetailsWithoutAChecker(t *testing.T) {
	store := newStore()
	in := validCreate(store.putPDF(jdWithContacts()))
	in.Location = ptr("Quận 1, Zalo: Sao Mai HR")
	got, err := newService(t, &fakeRepository{}, store).Create(context.Background(), uuid.New(), "recruiter", in)
	if err != nil {
		t.Fatal(err)
	}
	want := append([]string{"Zalo: Sao Mai HR"}, jdContacts...)
	if got.InputWarnings == nil || !slices.Equal(got.InputWarnings.ContactDetails, want) {
		t.Fatalf("warnings = %+v, want contact details %q", got.InputWarnings, want)
	}
	// Both lists are arrays in JSON, also the one that found nothing.
	body, err := json.Marshal(got.InputWarnings)
	if err != nil || !strings.Contains(string(body), `"unrecognized_requirements":[]`) {
		t.Fatalf("json = %s, %v", body, err)
	}
}

func TestInputWarningsHoldBothLists(t *testing.T) {
	store := newStore()
	svc := newService(t, &fakeRepository{}, store)
	svc.SetInputChecker(&fakeInputChecker{})
	got, err := svc.Create(context.Background(), uuid.New(), "recruiter", createWith(store, "ChiBao"))
	if err != nil || got.InputWarnings == nil {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
	if got.InputWarnings.ContactDetails == nil || len(got.InputWarnings.ContactDetails) != 0 {
		t.Fatalf("contact details = %#v, want an empty list", got.InputWarnings.ContactDetails)
	}

	in := createWith(store, "ChiBao")
	in.DocumentID = store.putPDF(jdWithContacts())
	got, err = svc.Create(context.Background(), uuid.New(), "recruiter", in)
	if err != nil || got.InputWarnings == nil || len(got.InputWarnings.UnrecognizedRequirements) != 1 ||
		!slices.Equal(got.InputWarnings.ContactDetails, jdContacts) {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
}

func TestContactWarningIsBounded(t *testing.T) {
	store := newStore()
	in := validCreate(store.putPDF(validText() + "a1@x.vn b2@x.vn c3@x.vn d4@x.vn e5@x.vn f6@x.vn"))
	got, err := newService(t, &fakeRepository{}, store).Create(context.Background(), uuid.New(), "recruiter", in)
	if err != nil || got.InputWarnings == nil || len(got.InputWarnings.ContactDetails) != domain.MaxContactDetails {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
}

// Only an edit that changes the JD or the location is checked again: the Recruiter was told about the rest.
func TestUpdateReportsContactDetailsOfAChangedJDOrLocation(t *testing.T) {
	location := func(value *string) domain.Edit {
		return domain.Edit{Location: domain.StringChange{Present: true, Value: value}}
	}
	for _, tt := range []struct {
		name string
		edit func(*fakeStore) domain.Edit
		want []string
	}{
		{"new JD", func(store *fakeStore) domain.Edit {
			id := store.putPDF(correctedText() + "Apply at bit.ly/saomai")
			return domain.Edit{DocumentID: domain.StringChange{Present: true, Value: &id}}
		}, []string{"bit.ly/saomai"}},
		{"new location", func(*fakeStore) domain.Edit { return location(ptr("Hotline: 1900 1234")) },
			append([]string{"Hotline: 1900 1234"}, jdContacts...)},
		{"cleared location", func(*fakeStore) domain.Edit { return location(nil) }, jdContacts},
		{"same location", func(*fakeStore) domain.Edit { return location(ptr(" Quận 1 ")) }, nil},
		{"other field", func(*fakeStore) domain.Edit {
			return domain.Edit{Title: domain.StringChange{Present: true, Value: ptr("New title")}}
		}, nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo, store := pdfPosting(t, jdWithContacts())
			repo.record.Status, repo.record.Location = domain.StatusRejected, ptr("Quận 1")
			got, err := newService(t, repo, store).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID, tt.edit(store))
			if err != nil {
				t.Fatal(err)
			}
			if tt.want == nil {
				if got.InputWarnings != nil {
					t.Fatalf("warnings = %+v, want none", got.InputWarnings)
				}
				return
			}
			if got.InputWarnings == nil || !slices.Equal(got.InputWarnings.ContactDetails, tt.want) {
				t.Fatalf("warnings = %+v, want contact details %q", got.InputWarnings, tt.want)
			}
		})
	}
}

// A later read does not repeat the warning: it is not stored.
func TestGetCarriesNoInputWarnings(t *testing.T) {
	repo, store := pdfPosting(t, jdWithContacts())
	got, err := newService(t, repo, store).Get(context.Background(), uuid.New(), "recruiter", repo.record.ID)
	if err != nil || got.InputWarnings != nil {
		t.Fatalf("warnings = %+v, err = %v", got.InputWarnings, err)
	}
}
