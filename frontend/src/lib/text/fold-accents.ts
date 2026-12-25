/** Lowercases text and drops the accents, so a search for "da nang" finds "Đà Nẵng". */
export const foldAccents = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d");
