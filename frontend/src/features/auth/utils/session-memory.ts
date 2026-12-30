// Remembers that this browser has been signed in, so only such a visitor is told the session ended.
// A cookie, not localStorage, so the login page can read it while it renders on the server.
// It holds no account data and grants nothing.
export const SESSION_MEMORY_COOKIE = "rc-had-session";

export function rememberSignIn() {
  document.cookie = `${SESSION_MEMORY_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
}

export function forgetSignIn() {
  document.cookie = `${SESSION_MEMORY_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function hadSignIn() {
  return document.cookie
    .split("; ")
    .some((entry) => entry === `${SESSION_MEMORY_COOKIE}=1`);
}
