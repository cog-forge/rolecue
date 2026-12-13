-- An expected answer no longer has a length limit (it was 1000 characters on the reusable bank).
DO $$
DECLARE c record;
BEGIN
    FOR c IN SELECT con.conname FROM pg_constraint con
             WHERE con.conrelid = 'public.reusable_questions'::regclass AND con.contype = 'c'
               AND pg_get_constraintdef(con.oid) ILIKE '%expected_answer%char_length%'
    LOOP
        EXECUTE format('ALTER TABLE public.reusable_questions DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;
