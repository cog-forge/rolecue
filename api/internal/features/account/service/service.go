// Package service implements account erasure (KAN-280) and the personal data export (KAN-282).
package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/account/domain"
	"github.com/cog-forge/rolecue/api/internal/features/account/repository"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Repository is the data access the service needs.
type Repository interface {
	Account(context.Context, uuid.UUID) (domain.Identity, error)
	ActiveWork(context.Context, uuid.UUID) (domain.ErasureBlockers, error)
	StorageKeys(context.Context, uuid.UUID) ([]string, error)
	Erase(context.Context, uuid.UUID, bool) ([]string, error)
	HasPassword(context.Context, uuid.UUID) (bool, error)
	PendingPayment(context.Context, uuid.UUID) (bool, error)
	WalletBalance(context.Context, uuid.UUID) (int32, error)
	IntakeClosedPostings(context.Context, uuid.UUID) ([]uuid.UUID, error)
	ModelKeyInUse(context.Context, string) (bool, error)
	ExportProfile(context.Context, uuid.UUID) (domain.ExportProfile, error)
	ExportRoleProfiles(context.Context, uuid.UUID) ([]domain.ExportRoleProfile, error)
	ExportApplications(context.Context, uuid.UUID) ([]domain.ExportApplication, error)
	ExportInterviewSetups(context.Context, uuid.UUID) ([]domain.ExportInterviewSetup, error)
	ExportInterviews(context.Context, uuid.UUID) ([]domain.ExportInterview, error)
	ExportPostings(context.Context, uuid.UUID) ([]domain.ExportPosting, error)
	ExportRecruiterQuestionBank(context.Context, uuid.UUID) ([]domain.ExportRecruiterQuestion, error)
	ExportCandidateQuestionBank(context.Context, uuid.UUID) ([]domain.ExportCandidateQuestion, error)
	ExportWallet(context.Context, uuid.UUID) (domain.ExportWallet, error)
	ExportAvatars(context.Context, uuid.UUID) ([]domain.ExportAvatar, error)
	ExportListings(context.Context, uuid.UUID) ([]domain.ExportListing, error)
}

// Store is the part of the object store the service uses.
type Store interface {
	Delete(ctx context.Context, key string) error
	PresignGetWithOverrides(ctx context.Context, key string, ttl time.Duration, overrides storage.GetOverrides) (storage.SignedRequest, error)
}

// PostingSettler re-applies the terminal close rule to postings that lost an Application. The Application
// service provides it.
type PostingSettler interface {
	SettlePostings(ctx context.Context, postingIDs []uuid.UUID) error
}

// IdentityProof checks again who holds the session of a request. The auth service's verifier provides it.
type IdentityProof interface {
	VerifyPassword(ctx context.Context, request *http.Request, password string) error
	VerifyTOTP(ctx context.Context, request *http.Request, code string) error
	SessionStartedAt(ctx context.Context, request *http.Request) (time.Time, error)
}

// Mailer queues mail without waiting for the provider. The email Dispatcher satisfies it.
type Mailer interface{ Dispatch(string, email.Message) }

type Service struct {
	repository Repository
	store      Store
	settler    PostingSettler
	proof      IdentityProof
	mailer     Mailer
	now        func() time.Time
}

func NewService(repo *repository.Repository, store Store, settler PostingSettler, proof IdentityProof) *Service {
	return &Service{repository: repo, store: store, settler: settler, proof: proof, now: time.Now}
}

// SetMailer makes an erasure send its notice. Set it before the service serves requests.
func (s *Service) SetMailer(mailer Mailer) { s.mailer = mailer }

// Requirements reports what erasing the account will ask of its owner.
func (s *Service) Requirements(ctx context.Context, user authdomain.User, request *http.Request) (domain.ErasureRequirements, error) {
	var out domain.ErasureRequirements
	if err := erasable(user); err != nil {
		return out, err
	}
	var err error
	if out.HasPassword, err = s.repository.HasPassword(ctx, user.ID); err != nil {
		return out, err
	}
	out.HasTOTP = user.TwoFactorEnabled
	if out.RecentSignIn, err = s.signedInRecently(ctx, request); err != nil {
		return out, err
	}
	if out.WalletBalance, err = s.repository.WalletBalance(ctx, user.ID); err != nil {
		return out, err
	}
	out.PendingPayment, err = s.repository.PendingPayment(ctx, user.ID)
	return out, err
}

func erasable(user authdomain.User) error {
	if user.ID == uuid.Nil {
		return apperror.New(apperror.CodeInvalidToken, "authentication required")
	}
	if user.Role == "admin" {
		return apperror.New(apperror.CodeAdminCannotSelfDelete, "administrator accounts cannot be deleted here")
	}
	return nil
}

func (s *Service) signedInRecently(ctx context.Context, request *http.Request) (bool, error) {
	started, err := s.proof.SessionStartedAt(ctx, request)
	if err != nil {
		return false, err
	}
	return !started.IsZero() && s.now().Sub(started) <= domain.RecentSignInWindow, nil
}

// proveIdentity asks for the current password or an authenticator code. An account with neither (social
// sign-in only) must have signed in within domain.RecentSignInWindow.
func (s *Service) proveIdentity(ctx context.Context, user authdomain.User, in domain.ErasureRequest, request *http.Request) error {
	hasPassword, err := s.repository.HasPassword(ctx, user.ID)
	if err != nil {
		return err
	}
	switch {
	case hasPassword && in.Password != "":
		return s.proof.VerifyPassword(ctx, request, in.Password)
	case user.TwoFactorEnabled && in.TOTPCode != "":
		return s.proof.VerifyTOTP(ctx, request, in.TOTPCode)
	case hasPassword || user.TwoFactorEnabled:
		return apperror.New(apperror.CodeReauthRequired, "enter your current password or an authenticator code")
	}
	recent, err := s.signedInRecently(ctx, request)
	if err != nil {
		return err
	}
	if !recent {
		return apperror.New(apperror.CodeReauthRequired, "sign in again, then delete the account within 10 minutes")
	}
	return nil
}

// checkMoney refuses while a payment is in flight, and until the owner agrees to lose the coins left.
func (s *Service) checkMoney(ctx context.Context, userID uuid.UUID, forfeit bool) (int32, error) {
	pending, err := s.repository.PendingPayment(ctx, userID)
	if err != nil {
		return 0, err
	}
	if pending {
		return 0, pendingPaymentError()
	}
	balance, err := s.repository.WalletBalance(ctx, userID)
	if err != nil {
		return 0, err
	}
	if balance > 0 && !forfeit {
		return 0, forfeitError()
	}
	return balance, nil
}

func pendingPaymentError() error {
	return apperror.New(apperror.CodeAccountHasPendingPayment,
		"a top-up is still being processed; wait for it to finish or try again in 24 hours")
}

func forfeitError() error {
	return apperror.New(apperror.CodeWalletForfeitUnconfirmed, "confirm that the coins left in your wallet will be lost")
}

// Erase deletes the signed-in account. Order matters for retries: the checks run first, then the stored objects
// that only this account can reference (CVs, recordings, JD files, upload grants) are deleted (a missing object
// counts as deleted), and the database rows go in one transaction. A storage failure keeps the account and the
// call can be repeated. If the final in-transaction check finds new work, files removed by then stay removed.
//
// The current profile photo is selected under the account lock and deleted after the commit.
// Avatar models can be shared with other accounts (a copy bought from a listing),
// so the transaction decides which assets are orphans under the asset locks, and the objects of exactly those
// deleted rows are removed after the commit, one by one, and only when no asset stores the key any more. A failure
// there is logged and leaves an unreferenced object behind: the account is already gone and an orphan object
// is harmless, while a deleted object under a live avatar is not.
func (s *Service) Erase(ctx context.Context, user authdomain.User, in domain.ErasureRequest, request *http.Request) error {
	if err := erasable(user); err != nil {
		return err
	}
	confirm := strings.TrimSpace(in.Confirm)
	if confirm != domain.ErasureConfirmation && (user.Email == "" || !strings.EqualFold(confirm, user.Email)) {
		return apperror.New(apperror.CodeValidation, `confirm must be "DELETE" or your email address`)
	}
	// Before anything is revealed or removed.
	if err := s.proveIdentity(ctx, user, in, request); err != nil {
		return err
	}
	work, err := s.repository.ActiveWork(ctx, user.ID)
	if err != nil {
		return err
	}
	if !work.None() {
		return activeWorkError(work)
	}
	forfeited, err := s.checkMoney(ctx, user.ID, in.ForfeitBalance)
	if err != nil {
		return err
	}
	keys, err := s.repository.StorageKeys(ctx, user.ID)
	if err != nil {
		return err
	}
	for _, key := range keys {
		if isWebURL(key) {
			continue // a JD that was linked, not uploaded, has nothing in the store
		}
		if err := s.store.Delete(ctx, key); err != nil && !errors.Is(err, storage.ErrNotFound) {
			logger.FromContext(ctx).Error("account erasure: storage delete failed",
				logger.Op("account.erase"), logger.String("user_id", user.ID.String()), logger.Error(err))
			return apperror.Wrap(apperror.CodeInternal, "some of your files could not be removed and your account was kept; please try again", err)
		}
	}
	// A Candidate's Applications go with the account. If one was the last live Application of a posting
	// whose intake was closed, that posting must still close and refund its Recruiter, so the postings are
	// read before the rows go and settled after the commit.
	applied, err := s.repository.IntakeClosedPostings(ctx, user.ID)
	if err != nil {
		return err
	}
	objects, err := s.repository.Erase(ctx, user.ID, in.ForfeitBalance)
	if err != nil {
		switch {
		case errors.Is(err, repository.ErrPendingPayment):
			return pendingPaymentError()
		case errors.Is(err, repository.ErrBalanceNotForfeited):
			return forfeitError()
		case errors.Is(err, repository.ErrActiveWork):
			w, werr := s.repository.ActiveWork(ctx, user.ID)
			if werr != nil {
				return werr
			}
			return activeWorkError(w)
		}
		return err
	}
	if s.settler != nil && len(applied) > 0 {
		// The account is gone, so a failure cannot be reported as a failed erasure; SettlePostings logs it.
		_ = s.settler.SettlePostings(context.WithoutCancel(ctx), applied)
	}
	removed := s.removeUnreferencedObjects(ctx, user.ID, objects)
	logger.FromContext(ctx).Info("account erased", logger.Op("account.erase"),
		logger.String("user_id", user.ID.String()), logger.Int("object_count", len(keys)+removed))
	s.notifyErased(user, forfeited)
	return nil
}

// notifyErased tells the address of the erased account, in both interface languages: the account and its
// language preference no longer exist.
func (s *Service) notifyErased(user authdomain.User, forfeited int32) {
	if s.mailer == nil || user.Email == "" {
		return
	}
	english := "Your RoleCue account and its data have been deleted. If you did not do this, contact support right away."
	vietnamese := "Tài khoản RoleCue và dữ liệu của bạn đã bị xóa. Nếu không phải bạn thực hiện, hãy liên hệ hỗ trợ ngay."
	if forfeited > 0 {
		english += fmt.Sprintf(" The %d coins left in your wallet were forfeited.", forfeited)
		vietnamese += fmt.Sprintf(" %d xu còn lại trong ví đã bị hủy.", forfeited)
	}
	s.mailer.Dispatch("account:erased:"+user.ID.String(), email.Message{
		To:      user.Email,
		Subject: "Your RoleCue account was deleted / Tài khoản RoleCue đã bị xóa",
		Body:    english + "\n\n" + vietnamese + "\n",
	})
}

// removeUnreferencedObjects deletes the former profile photo and orphaned models after the commit.
// A model may still be stored by another asset, so check for references before deleting each object.
func (s *Service) removeUnreferencedObjects(ctx context.Context, userID uuid.UUID, objects []string) int {
	removed := 0
	seen := map[string]bool{}
	for _, key := range objects {
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		used, err := s.repository.ModelKeyInUse(ctx, key)
		if err == nil && used {
			continue
		}
		if err == nil {
			err = s.store.Delete(ctx, key)
			if errors.Is(err, storage.ErrNotFound) {
				err = nil
			}
		}
		if err != nil {
			// The key is an opaque object id (no personal data) and the only way to find the leftover object.
			logger.FromContext(ctx).Error("account erasure: storage object left behind",
				logger.Op("account.erase"), logger.String("user_id", userID.String()), logger.String("key", key), logger.Error(err))
			continue
		}
		removed++
	}
	return removed
}

// activeWorkError formats the refusal when a Recruiter still has live postings or any Application rows on
// their postings (including decided Applications on closed postings, which require support/Admin handling
// before erasure because deleting the account would erase those Candidates' history).
func activeWorkError(w domain.ErasureBlockers) error {
	return apperror.New(apperror.CodeAccountHasActiveWork, fmt.Sprintf(
		"close your work before deleting the account: %d open job postings, %d applications on your postings",
		w.OpenPostings, w.ApplicationsInProgress))
}

func isWebURL(key string) bool {
	lower := strings.ToLower(key)
	return strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://")
}

// Export builds the signed-in account's data package. A Candidate gets candidate data; a Recruiter
// gets the profile and their own postings. Other roles are refused. One audit line is written per
// export with the user id and the time only, never any content or link.
func (s *Service) Export(ctx context.Context, user authdomain.User) (domain.DataExport, error) {
	if user.ID == uuid.Nil {
		return domain.DataExport{}, apperror.New(apperror.CodeInvalidToken, "authentication required")
	}
	if user.Role != "candidate" && user.Role != "recruiter" {
		return domain.DataExport{}, apperror.New(apperror.CodeForbidden, "this account has no exportable data")
	}
	now := s.now().UTC()
	out := domain.DataExport{GeneratedAt: now, LinkTTLSeconds: int(domain.ExportLinkTTL / time.Second)}
	var err error
	if out.Profile, err = s.repository.ExportProfile(ctx, user.ID); err != nil {
		return domain.DataExport{}, err
	}
	if out.Wallet, err = s.repository.ExportWallet(ctx, user.ID); err != nil {
		return domain.DataExport{}, err
	}
	if out.Avatars, err = s.repository.ExportAvatars(ctx, user.ID); err != nil {
		return domain.DataExport{}, err
	}
	if out.MarketplaceListings, err = s.repository.ExportListings(ctx, user.ID); err != nil {
		return domain.DataExport{}, err
	}
	if user.Role == "recruiter" {
		if out.Postings, err = s.repository.ExportPostings(ctx, user.ID); err != nil {
			return domain.DataExport{}, err
		}
		if out.QuestionBank, err = s.repository.ExportRecruiterQuestionBank(ctx, user.ID); err != nil {
			return domain.DataExport{}, err
		}
	} else if err = s.candidateData(ctx, user.ID, &out); err != nil {
		return domain.DataExport{}, err
	}
	logger.FromContext(ctx).Info("account data exported", logger.Op("account.export"),
		logger.String("user_id", user.ID.String()), logger.String("at", now.Format(time.RFC3339)))
	return out, nil
}

func (s *Service) candidateData(ctx context.Context, id uuid.UUID, out *domain.DataExport) (err error) {
	if out.RoleProfiles, err = s.repository.ExportRoleProfiles(ctx, id); err != nil {
		return err
	}
	if out.Applications, err = s.repository.ExportApplications(ctx, id); err != nil {
		return err
	}
	if out.InterviewSetups, err = s.repository.ExportInterviewSetups(ctx, id); err != nil {
		return err
	}
	if out.Interviews, err = s.repository.ExportInterviews(ctx, id); err != nil {
		return err
	}
	if out.PracticeQuestionBank, err = s.repository.ExportCandidateQuestionBank(ctx, id); err != nil {
		return err
	}
	for n := range out.Applications {
		a := &out.Applications[n]
		if a.CVKey == nil || *a.CVKey == "" || isWebURL(*a.CVKey) {
			continue
		}
		if a.CV, err = s.link(ctx, *a.CVKey, storage.GetOverrides{ContentDisposition: "attachment"}); err != nil {
			return err
		}
	}
	for n := range out.Interviews {
		i := &out.Interviews[n]
		if i.RecordKey == nil || *i.RecordKey == "" {
			continue
		}
		if i.Recording, err = s.link(ctx, *i.RecordKey, storage.GetOverrides{ContentDisposition: "attachment"}); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) link(ctx context.Context, key string, overrides storage.GetOverrides) (*domain.DownloadLink, error) {
	req, err := s.store.PresignGetWithOverrides(ctx, key, domain.ExportLinkTTL, overrides)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "download links are unavailable", err)
	}
	return &domain.DownloadLink{URL: req.URL, ExpiresAt: req.ExpiresAt}, nil
}
