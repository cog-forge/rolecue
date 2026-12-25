import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The shadows declared in globals.css, so that a caller's shadow class replaces them.
const twMerge = extendTailwindMerge({
  extend: { theme: { shadow: ["card", "pop", "pop-sm"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
