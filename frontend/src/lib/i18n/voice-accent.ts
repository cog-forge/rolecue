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
