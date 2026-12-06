-- Admin business settings: the numbers an operator may change without a deploy (coin prices, interview
-- content sizes, session lifecycle timeouts). Append-only versions like the Interview Behavior Guidelines
-- (000033): every save inserts a row holding all values, rows are never updated or deleted, and the current
-- settings are the highest version. No row means the built-in defaults (env, then code), so nothing changes
-- until an Admin saves. updated_by is a plain column, not a foreign key: the history must outlive the account.
-- The CHECK constraints repeat the bounds of the Go validation so a bad value can never be stored. Only the
-- practice price may be 0 (a free practice session); the slot prices stay at 1 or more because the ledger
-- refuses a zero amount and a free keyed purchase would leave no row to detect a replay by. A marketplace price
-- can never pass 1000000 (avatar_listings_price_chk, 000036 holds the same ceiling). The per-topic
-- question minimum may only go up from 5: the Roadmap scores a topic on a window of its 5 most recent distinct
-- questions (roadmap/domain.WindowSize), so a smaller bank per topic could never reach "achieved".
BEGIN;

CREATE TABLE public.business_settings (
    id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    version                       integer NOT NULL UNIQUE,
    practice_price_coins          integer NOT NULL,
    inventory_slot_price_coins    integer NOT NULL,
    interview_slot_price_coins    integer NOT NULL,
    marketplace_min_price_coins   integer NOT NULL,
    marketplace_max_price_coins   integer NOT NULL,
    core_questions                integer NOT NULL,
    follow_ups_per_question       integer NOT NULL,
    question_bank_size            integer NOT NULL,
    min_questions_per_topic       integer NOT NULL,
    abandoned_session_minutes     integer NOT NULL,
    stale_recording_grace_minutes integer NOT NULL,
    updated_by                    uuid NOT NULL,
    created_at                    timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT business_settings_version_check CHECK (version >= 1),
    CONSTRAINT business_settings_practice_check CHECK (practice_price_coins BETWEEN 0 AND 1000),
    CONSTRAINT business_settings_inventory_check CHECK (inventory_slot_price_coins BETWEEN 1 AND 1000),
    CONSTRAINT business_settings_interview_slot_check CHECK (interview_slot_price_coins BETWEEN 1 AND 1000),
    CONSTRAINT business_settings_market_min_check CHECK (marketplace_min_price_coins BETWEEN 1 AND 1000000),
    CONSTRAINT business_settings_market_max_check CHECK (
        marketplace_max_price_coins >= marketplace_min_price_coins AND marketplace_max_price_coins <= 1000000
    ),
    CONSTRAINT business_settings_core_check CHECK (core_questions BETWEEN 1 AND 20),
    CONSTRAINT business_settings_follow_up_check CHECK (follow_ups_per_question BETWEEN 0 AND 3),
    CONSTRAINT business_settings_bank_check CHECK (question_bank_size BETWEEN 5 AND 100),
    CONSTRAINT business_settings_topic_check CHECK (min_questions_per_topic BETWEEN 5 AND 20),
    CONSTRAINT business_settings_abandon_check CHECK (abandoned_session_minutes BETWEEN 1 AND 1440),
    CONSTRAINT business_settings_grace_check CHECK (stale_recording_grace_minutes BETWEEN 1 AND 60)
);

-- The price one interview slot cost when the Recruiter funded it. The refund at the terminal close credits
-- this price, never the current one, so an Admin price change cannot mint or burn coins. NULL means funded
-- before prices were configurable, when the price was always 1 coin.
ALTER TABLE public.job_postings
    ADD COLUMN interview_slot_price integer,
    ADD CONSTRAINT job_postings_interview_slot_price_check
        CHECK (interview_slot_price IS NULL OR interview_slot_price BETWEEN 1 AND 1000);

COMMIT;
