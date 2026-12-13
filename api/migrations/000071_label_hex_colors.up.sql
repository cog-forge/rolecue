-- Label colours: a palette name or any hex colour (#rrggbb).
ALTER TABLE public.bank_labels DROP CONSTRAINT IF EXISTS bank_labels_color_check;
ALTER TABLE public.bank_labels ADD CONSTRAINT bank_labels_color_check
    CHECK (color ~ '^(gray|red|orange|yellow|green|teal|blue|purple|pink|#[0-9a-f]{6})$');
