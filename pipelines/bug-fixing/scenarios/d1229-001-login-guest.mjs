// A guest (never signed in) opens a workspace page.
export default {
  name: "d1229-001-login-guest",
  path: "/settings",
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
  wait: 6000,
};
