package service

import (
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/profile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func invalid(message string) error { return apperror.New(apperror.CodeValidation, message) }
func validatePatch(p *domain.Patch, role string, imageHosts []string) error {
	if !p.FullName.Present && !p.Image.Present && !p.PhotoUploadID.Present && !p.CompanyName.Present && !p.CompanyWebsite.Present {
		return invalid("at least one profile field is required")
	}
	if p.PhotoUploadID.Present && p.Image.Present {
		return invalid("send either image or photo_upload_id")
	}
	if role != "recruiter" && (p.CompanyName.Present || p.CompanyWebsite.Present) {
		return apperror.New(apperror.CodeForbidden, "company fields are only available to recruiters")
	}
	for _, v := range []*domain.StringChange{&p.FullName, &p.Image, &p.CompanyName, &p.CompanyWebsite} {
		if v.Value != nil {
			s := strings.TrimSpace(*v.Value)
			v.Value = &s
		}
	}
	// Every refused field is reported at once, so the form marks all of them after one save.
	var issues []apperror.FieldIssue
	var messages []string
	refuse := func(message string, issue apperror.FieldIssue) {
		issues, messages = append(issues, issue), append(messages, message)
	}
	if p.FullName.Present {
		n := 0
		if p.FullName.Value != nil {
			n = utf8.RuneCountInString(*p.FullName.Value)
		}
		if n < 1 {
			refuse("full_name must contain 1 to 100 characters", apperror.Field("full_name", apperror.ReasonRequired))
		} else if n > 100 {
			refuse("full_name must contain 1 to 100 characters", apperror.TooLong("full_name", 100))
		} else if !plainName(*p.FullName.Value) {
			refuse("full_name must be a name", apperror.Field("full_name", apperror.ReasonInvalid))
		}
	}
	if p.CompanyName.Value != nil {
		if *p.CompanyName.Value == "" {
			p.CompanyName.Value = nil
		} else if utf8.RuneCountInString(*p.CompanyName.Value) > 200 {
			refuse("company_name must contain at most 200 characters", apperror.TooLong("company_name", 200))
		} else if !plainName(*p.CompanyName.Value) {
			refuse("company_name must be a name", apperror.Field("company_name", apperror.ReasonInvalid))
		}
	}
	if p.CompanyWebsite.Value != nil && *p.CompanyWebsite.Value == "" {
		p.CompanyWebsite.Value = nil
	}
	if p.Image.Value != nil && (!validURL(*p.Image.Value) || !allowedImageHost(*p.Image.Value, imageHosts)) {
		refuse("image must be an HTTPS URL on an allowed image host, at most 2048 characters", apperror.Field("image", apperror.ReasonInvalid))
	}
	if p.CompanyWebsite.Value != nil && (!validURL(*p.CompanyWebsite.Value) || !hasDomain(*p.CompanyWebsite.Value)) {
		refuse("company_website must be an HTTPS URL without credentials, at most 2048 characters", apperror.Field("company_website", ReasonHTTPSURL))
	}
	if len(issues) > 0 {
		return apperror.Invalid(strings.Join(messages, "; "), issues...)
	}
	return nil
}

// plainName accepts what could be the name of a person or a company: letters in it, no markup, and not a
// script address.
func plainName(value string) bool {
	return textsafe.Meaningful(value, 2) && !strings.ContainsAny(value, "<>") && !scriptAddress.MatchString(value)
}

var scriptAddress = regexp.MustCompile(`(?i)^\s*(javascript|data|vbscript|file):`)

// hostWithDomain is a host that ends in a top-level domain, so "https://." is not a website.
var hostWithDomain = regexp.MustCompile(`(?i)^[^.\s]+(\.[^.\s]+)*\.(\p{L}{2,}|xn--[a-z0-9-]+)\.?$`)

func hasDomain(address string) bool {
	u, err := url.Parse(address)
	return err == nil && hostWithDomain.MatchString(u.Hostname())
}

// ReasonHTTPSURL: a link must be an https:// address.
const ReasonHTTPSURL = "https_url"

func validURL(s string) bool {
	if utf8.RuneCountInString(s) > 2048 {
		return false
	}
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.Opaque == ""
}

func validateOnboarding(current domain.Profile, patch domain.Patch) error {
	if current.OnboardingCompleted || current.Role == "admin" {
		return nil
	}
	if !current.OnboardingRoleSelected {
		return apperror.New(apperror.CodeForbidden, "choose your role before completing your profile")
	}
	var missing []apperror.FieldIssue
	var messages []string
	need := func(field string) {
		missing = append(missing, apperror.Field(field, apperror.ReasonRequired))
		messages = append(messages, field+" is required to complete onboarding")
	}
	if !patch.FullName.Present {
		need("full_name")
	}
	if current.Role == "recruiter" {
		if !patch.CompanyName.Present || patch.CompanyName.Value == nil || strings.TrimSpace(*patch.CompanyName.Value) == "" {
			need("company_name")
		}
		if !patch.CompanyWebsite.Present || patch.CompanyWebsite.Value == nil {
			need("company_website")
		}
	}
	if len(missing) > 0 {
		return apperror.Invalid(strings.Join(messages, "; "), missing...)
	}
	return nil
}
