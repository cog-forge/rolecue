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
      const accent =
        language && dialect.endsWith(` ${language}`)
          ? dialect.slice(0, -(language.length + 1))
          : dialect;
      return `${name} (${accent})`;
    } catch {
      return `${name} (${voiceLocale})`;
    }
  };
}
