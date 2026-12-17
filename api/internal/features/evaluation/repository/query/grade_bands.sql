-- name: GetGradeBands :one
SELECT bands FROM public.recruiter_grade_bands WHERE user_id = @user_id;

-- name: UpsertGradeBands :exec
INSERT INTO public.recruiter_grade_bands (user_id, bands)
VALUES (@user_id, @bands)
ON CONFLICT (user_id) DO UPDATE SET bands = EXCLUDED.bands, updated_at = now();

-- name: DeleteGradeBands :exec
DELETE FROM public.recruiter_grade_bands WHERE user_id = @user_id;
