export const dashboardKeys = {
  // Prefix of every dashboard query: other screens invalidate it after they change what it counts.
  all: (userId: string) => ["recruiter-dashboard", userId] as const,
};
