-- Postgres cannot drop an enum value; withdrawn rows become rejected.
UPDATE public.applications SET status = 'rejected', reject_reason = 'Withdrawn by the candidate.' WHERE status = 'withdrawn';
