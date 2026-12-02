//go:build integration

package tests

import (
	"fmt"
	"strconv"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/interviews/domain"
	"github.com/google/uuid"
)

const matrixChecksum = "local-test-checksum"

type matrixFixtures struct {
	actors map[string]uuid.UUID

	roleProfile, roadmapItem, roleUpload                   uuid.UUID
	posting, postingQuestion, application, nextApplication uuid.UUID
	practice, recruitment, activeRecruitment               uuid.UUID
	rubric, voice, metric, coinPackage                     uuid.UUID

	avatars, unlistedAvatars, listings   map[string]uuid.UUID
	photos, photoUploads, postingUploads map[string]uuid.UUID
	orders                               map[string]int64
}

func newMatrixFixtures(t *testing.T, s *seed) matrixFixtures {
	t.Helper()
	f := matrixFixtures{
		actors:  make(map[string]uuid.UUID),
		avatars: make(map[string]uuid.UUID), unlistedAvatars: make(map[string]uuid.UUID),
		listings: make(map[string]uuid.UUID), photos: make(map[string]uuid.UUID), photoUploads: make(map[string]uuid.UUID),
		postingUploads: make(map[string]uuid.UUID), orders: make(map[string]int64),
	}
	for _, pair := range [][2]string{
		{"candidate", "candidate"}, {"other-candidate", "candidate"}, {"recruiter", "recruiter"}, {"other-recruiter", "recruiter"},
		{"admin", "admin"}, {"no-mfa", "admin"},
		{"locked-admin", "admin"}, {"unverified-admin", "admin"},
		{"locked-candidate", "candidate"}, {"unverified-candidate", "candidate"},
		{"locked-recruiter", "recruiter"}, {"unverified-recruiter", "recruiter"},
		{"pending-candidate", "candidate"}, {"pending-recruiter", "recruiter"},
	} {
		name, role := pair[0], pair[1]
		id := s.user(role)
		f.actors[name] = id
		if name != "pending-candidate" && name != "pending-recruiter" {
			s.exec(`UPDATE public.users SET onboarding_status = 'completed' WHERE id = $1`, id)
		}
		if role == "admin" && name != "no-mfa" {
			s.exec(`UPDATE public.users SET two_factor_enabled = true WHERE id = $1`, id)
		}
	}
	for _, role := range matrixRoleOrder {
		s.exec(`UPDATE public.users SET is_locked = true WHERE id = $1`, f.actors["locked-"+role.name])
		s.exec(`UPDATE public.users SET email_verified = false WHERE id = $1`, f.actors["unverified-"+role.name])
	}

	for _, role := range []string{"candidate", "recruiter", "other-recruiter"} {
		owner := f.actors[role]
		inv := uuid.New()
		s.exec(`INSERT INTO public.inventories (id,user_id,slot) VALUES ($1,$2,2)`, inv, owner)
		s.later(`DELETE FROM public.inventories WHERE id=$1`, inv)
		avatar, asset := seedMatrixAvatar(s, inv, owner)
		f.avatars[role] = avatar
		if role == "other-recruiter" {
			continue
		}
		f.unlistedAvatars[role], _ = seedMatrixAvatar(s, inv, owner)
		listing, photo, upload := uuid.New(), uuid.New(), uuid.New()
		f.listings[role], f.photos[role], f.photoUploads[role] = listing, photo, upload
		s.exec(`INSERT INTO public.avatar_listings (id,seller_id,asset_id,title,price_coins,rights_note,default_personality)
		        VALUES ($1,$2,$3,'Matrix Listing',5,'Owned test asset','calm')`, listing, owner, asset)
		s.later(`DELETE FROM public.avatar_listings WHERE id=$1`, listing)
		s.exec(`UPDATE public.users SET profile_photo_key=$2 WHERE id=$1`, owner, photo)
		s.exec(`INSERT INTO public.upload_grants (key,owner_id,purpose) VALUES ($1,$2,'profile_photo')`, upload, owner)
		order := 10_000_000_000 + int64(uuid.New().ID())
		f.orders[role] = order
		tx := uuid.New()
		s.exec(`INSERT INTO public.transactions (id,"from","to",amount,currency,status,payos_order_code)
		        VALUES ($1,'system',$2,5,'VND','success',$3)`, tx, owner.String(), strconv.FormatInt(order, 10))
		s.later(`DELETE FROM public.transactions WHERE id=$1`, tx)
	}

	candidate, recruiter := f.actors["candidate"], f.actors["recruiter"]
	f.roleProfile = s.roleProfile(candidate)
	f.roadmapItem = uuid.New()
	s.exec(`UPDATE public.role_profiles SET status='confirmed' WHERE id=$1`, f.roleProfile)
	s.exec(`WITH rm AS (INSERT INTO public.roadmaps (role_profile_id,generation_status) VALUES ($1,'ready') RETURNING id)
	        INSERT INTO public.roadmap_items (id,roadmap_id,title,position) SELECT $2::uuid,id,'Matrix topic',0 FROM rm`, f.roleProfile, f.roadmapItem)
	s.exec(`INSERT INTO public.core_questions (jd_id,content) SELECT jd_id,'How would you verify a change?' FROM public.role_profiles WHERE id=$1`, f.roleProfile)
	s.later(`DELETE FROM public.core_questions WHERE jd_id=(SELECT jd_id FROM public.role_profiles WHERE id=$1)`, f.roleProfile)

	f.voice = s.voice("Matrix voice")
	f.posting = s.posting(recruiter, "Matrix posting")
	s.exec(`UPDATE public.job_postings SET required_avatar_id=$2, required_voice_id=$3 WHERE id=$1`, f.posting, f.avatars["recruiter"], f.voice)
	f.postingQuestion = uuid.New()
	s.exec(`INSERT INTO public.core_questions (id,jd_id,content) SELECT $2::uuid,jd_id,'How would you verify a change?' FROM public.job_postings WHERE id=$1`, f.posting, f.postingQuestion)
	s.later(`DELETE FROM public.core_questions WHERE id=$1`, f.postingQuestion)
	f.application = s.application(f.posting, candidate)
	s.exec(`UPDATE public.applications SET status='interviewed', interview_deadline=now() WHERE id=$1`, f.application)
	nextPosting := s.posting(recruiter, "Matrix eligible posting")
	s.exec(`UPDATE public.job_postings SET required_avatar_id=$2, required_voice_id=$3 WHERE id=$1`, nextPosting, f.avatars["recruiter"], f.voice)
	f.nextApplication = s.application(nextPosting, candidate)
	s.exec(`UPDATE public.applications SET status='interview_eligible', interview_deadline=now()+interval '24 hours' WHERE id=$1`, f.nextApplication)

	f.practice = s.interview(interviewSpec{roleProfileID: f.roleProfile, interviewType: domain.TypePractice})
	f.recruitment = s.interview(interviewSpec{roleProfileID: f.roleProfile, interviewType: domain.TypeRecruitment, applicationID: uuidPtr(f.application), score: f64Ptr(72)})
	f.activeRecruitment = s.interview(interviewSpec{roleProfileID: f.roleProfile, interviewType: domain.TypeRecruitment, applicationID: uuidPtr(f.nextApplication)})
	s.exec(`UPDATE public.interviews SET completed_at=now(), end_reason='completed', record_status='ready', record_path=$2
	        WHERE id=$1`, f.recruitment, "matrix/recordings/"+f.recruitment.String())
	s.turn(f.recruitment, 1, "Fixture prompt", "Fixture answer")
	s.exec(`INSERT INTO public.interview_setups (type,role_profile_id,avatar_id,voice_id,environment)
	        VALUES ('practice',$1,$2,$3,'office')`, f.roleProfile, f.avatars["candidate"], f.voice)

	f.roleUpload = uuid.New()
	s.exec(`INSERT INTO public.upload_grants (key,owner_id,purpose) VALUES ($1,$2,'role_profile_pdf')`, f.roleUpload, candidate)
	for _, owner := range []string{"recruiter", "other-recruiter"} {
		f.postingUploads[owner] = uuid.New()
		s.exec(`INSERT INTO public.upload_grants (key,owner_id,purpose) VALUES ($1,$2,'job_posting_pdf')`, f.postingUploads[owner], f.actors[owner])
	}
	f.rubric = uuid.New()
	s.exec(`INSERT INTO public.rubrics (id,name,question_type,scope,owner_id) VALUES ($1,'Matrix rubric','technical','recruiter',$2)`, f.rubric, recruiter)
	if err := s.pool.QueryRow(s.ctx, `SELECT id FROM public.metrics ORDER BY id LIMIT 1`).Scan(&f.metric); err != nil {
		t.Fatal("no evaluation metric available")
	}
	f.coinPackage = uuid.New()
	s.exec(`INSERT INTO public.coin_packages (id,name,price,amount,currency) VALUES ($1,'Matrix package',50000,5,'VND')`, f.coinPackage)
	s.later(`DELETE FROM public.coin_packages WHERE id=$1`, f.coinPackage)
	return f
}

func seedMatrixAvatar(s *seed, inventory, owner uuid.UUID) (avatar, asset uuid.UUID) {
	avatar, asset = uuid.New(), uuid.New()
	s.exec(`INSERT INTO public.avatar_assets (id,created_by,model_path) VALUES ($1,$2,$3)`, asset, owner, fmt.Sprintf("matrix/%s.vrm", asset))
	s.later(`DELETE FROM public.avatar_assets WHERE id=$1`, asset)
	s.exec(`INSERT INTO public.avatars (id,inventory_id,name,asset_id,personality)
	        VALUES ($1,$2,'Matrix Avatar',$3,'calm')`, avatar, inventory, asset)
	s.later(`DELETE FROM public.avatars WHERE id=$1`, avatar)
	return avatar, asset
}
