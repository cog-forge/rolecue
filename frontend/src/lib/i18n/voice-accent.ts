import { useLocale } from "next-intl";

/** Names a voice's accent in the reader's language: "en-GB" reads as "British English". */
export function useVoiceAccent() {
  const locale = useLocale();
  return (voiceLocale: string | null | undefined) => {
    if (!voiceLocale) return undefined;
    try {
      const names = new Intl.DisplayNames([locale], {
        type: "language",
        languageDisplay: "dialect",
      });
      return names.of(voiceLocale) ?? voiceLocale;
    } catch {
      // A catalogue locale the browser cannot read is still better shown than hidden.
      return voiceLocale;
    }
  };
}

// Browsers name an accent either "British English" or "English (United Kingdom)". A voice reads best as the short
// form: "Ryan (British)".
const SHORT_REGION: Record<string, string> = {
  "United States": "American",
  "United Kingdom": "British",
};

/** A voice as "Jenny (American)": the name and the accent without repeating the language. */
export function useVoiceLabel() {
  const locale = useLocale();
  return (name: string, voiceLocale: string | null | undefined) => {
    if (!voiceLocale) return name;
    try {
      const dialect = new Intl.DisplayNames([locale], {
        type: "language",
        languageDisplay: "dialect",
      }).of(voiceLocale);
      const language = new Intl.DisplayNames([locale], { type: "language" }).of(
        voiceLocale.split("-")[0],
      );
      if (!dialect) return name;
      let accent = dialect;
      if (language && dialect.endsWith(` ${language}`))
        accent = dialect.slice(0, -(language.length + 1));
      else {
        const region = /\((.+)\)$/.exec(dialect)?.[1];
        if (region) accent = SHORT_REGION[region] ?? region;
      }
      return `${name} (${accent})`;
    } catch {
      return `${name} (${voiceLocale})`;
    }
  };
}
