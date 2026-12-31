/** True when both genders are known and the voice does not match the model. */
export function voiceMismatch(
  avatarGender: string | null | undefined,
  voiceGender: string | null | undefined,
) {
  const voice = voiceGender?.toLowerCase();
  return (
    !!avatarGender &&
    (voice === "female" || voice === "male") &&
    voice !== avatarGender
  );
}
