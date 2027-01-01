-- A listing no longer carries a default personality for the avatar it sells: avatars have none (migration 000141).
ALTER TABLE public.avatar_listings
    DROP CONSTRAINT IF EXISTS avatar_listings_personality_chk,
    DROP COLUMN IF EXISTS default_personality;
