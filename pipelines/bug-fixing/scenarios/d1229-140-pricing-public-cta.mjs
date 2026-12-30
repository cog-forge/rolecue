// Signed-in recruiter opens /pricing.
// PublicPageShell header shows "Open workspace" and the main CTA routes to the recruiter workspace.
export default {
  name: "d1229-140-pricing-public-cta",
  path: "/pricing",
  viewport: { width: 1280, height: 900 },
  user: { role: "recruiter" },
  api(u) {
    if (u.pathname === "/api/auth/get-session")
      return {
        session: { id: "sess-1" },
        user: {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Rec Ruiter",
          email: "rec@example.com",
          role: "recruiter",
        },
      };
  },
  selector: "header",
};
