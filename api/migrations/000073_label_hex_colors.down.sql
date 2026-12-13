UPDATE public.bank_labels SET color = 'gray' WHERE color LIKE '#%';
ALTER TABLE public.bank_labels DROP CONSTRAINT IF EXISTS bank_labels_color_check;
ALTER TABLE public.bank_labels ADD CONSTRAINT bank_labels_color_check
    CHECK (color IN ('gray','red','orange','yellow','green','teal','blue','purple','pink'));
