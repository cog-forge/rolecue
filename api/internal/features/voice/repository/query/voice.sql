-- name: ListActiveVoices :many
SELECT id, name, locale, gender
FROM public.voices
WHERE is_active
ORDER BY lower(name), id
LIMIT @page_limit OFFSET @page_offset;

-- name: CountActiveVoices :one
SELECT count(*) FROM public.voices WHERE is_active;

-- name: GetActiveVoiceForPreview :one
SELECT id, provider_voice_id, locale
FROM public.voices
WHERE id = @id AND is_active AND provider_voice_id IS NOT NULL;
