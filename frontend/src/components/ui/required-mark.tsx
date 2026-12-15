// Class names that add a red asterisk after a required field's label. It is drawn by CSS, so the label's own text
// (what screen readers and tests read) stays unchanged; pair it with aria-required on the field.
export const requiredStar =
  "after:ml-0.5 after:font-semibold after:text-destructive after:content-['*']";
