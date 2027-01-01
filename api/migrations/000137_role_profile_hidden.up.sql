-- A Candidate deleting a practised Role Profile hides it: its interviews, reports and coin history stay.
ALTER TABLE public.role_profiles ADD COLUMN hidden_at timestamptz;
