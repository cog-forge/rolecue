// New Role Profile page: heading updated to "Create Role Profile" and step 1 updated to "Add requirements".
const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};

export default {
  name: "d1229-062-role-create-heading-step",
  path: "/role-profiles/new",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api() {},
  selector: "main",
};
