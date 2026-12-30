// Unauthenticated visitor opening /jobs is redirected to /login?returnTo=%2Fjobs without session=ended notice.
export default {
  name: "d1229-151-jobs-guest-redirect",
  path: "/jobs",
  viewport: { width: 900, height: 820 },
  user: null,
  api(u) {
    if (u.pathname === "/auth/me")
      return {
        __status: 401,
        body: {
          success: false,
          error: {
            code: "INVALID_TOKEN",
            message: "a valid session is required",
          },
        },
      };
  },
  wait: 5000,
};
