// A stored address as a web link, or null. Only http(s) is accepted, so a stored value can never become a
// javascript: URL.
export function webUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}
