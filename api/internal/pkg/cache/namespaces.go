package cache

import "github.com/google/uuid"

// Canonical namespace builders for Job Posting lifecycle & Question Banks.
// Embed Epoch(ns) in cache keys and call Bump(ns...) after DB commits.

// NSSessions covers every cached session check; bumped when an account is locked or unlocked.
func NSSessions() string { return "auth:sessions" }

func NSJobBoard() string { return "jobboard" }

func NSJobBoardCandidate(candidateID uuid.UUID) string {
	return "jobboard:cand:" + candidateID.String()
}

func NSJobPostingOwner(recruiterID uuid.UUID) string {
	return "jobposting:owner:" + recruiterID.String()
}

func NSPosting(postingID uuid.UUID) string {
	return "posting:" + postingID.String()
}

func NSModeration() string { return "moderation" }

func NSRecruiterOverview(recruiterID uuid.UUID) string {
	return "recruiter:overview:" + recruiterID.String()
}

func NSAdminOverview() string { return "admin:overview" }

func NSEvalMetrics() string { return "eval:metrics" }

func NSRubricsGlobal() string { return "rubrics:global" }

func NSRubricsOwner(ownerID uuid.UUID) string {
	return "rubrics:owner:" + ownerID.String()
}

func NSApplicationsOwner(recruiterID uuid.UUID) string {
	return "apps:owner:" + recruiterID.String()
}

func NSApplicationsPosting(postingID uuid.UUID) string {
	return "apps:posting:" + postingID.String()
}

func NSQBankOwner(ownerID uuid.UUID) string {
	return "qbank:owner:" + ownerID.String()
}

func NSQBankPerf(ownerID uuid.UUID) string {
	return "qbank:perf:" + ownerID.String()
}

func NSQBankGlobal() string { return "qbank:global" }
