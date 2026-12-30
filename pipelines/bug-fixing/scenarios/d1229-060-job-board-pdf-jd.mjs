// Job Board detail: renders the original JD PDF in an embedded viewer with an Open PDF link instead of raw extracted text.
import { candidate, id } from "./_batch-1216.mjs";

const postingId = id(1, "3");
const basePosting = {
  id: postingId,
  title: "Java Backend Engineer",
  company_name: "Lotus Systems",
  location: "Hồ Chí Minh",
  employment_type: "Full-time",
  salary_min: 1800,
  salary_max: 2600,
  salary_currency: "USD",
  seniority_level: "mid",
  created_at: "2026-12-20T08:00:00Z",
  published_at: "2026-12-20T08:00:00Z",
  top_skills: ["Java", "Spring Boot", "PostgreSQL"],
  required_skill_count: 3,
};

export default {
  name: "d1229-060-job-board-pdf-jd",
  path: `/jobs/${postingId}`,
  viewport: { width: 1280, height: 960 },
  user: candidate,
  api(u) {
    if (u.pathname === `/job-board/${postingId}`) {
      return {
        ...basePosting,
        company_website: "https://lotus.example.com",
        posted_by: "Rec Ruiter",
        interview_duration: 30,
        interview_window_hours: 48,
        raw_text:
          "NORTHSTAR SYSTEMS / PEOPLE & CULTURE\nENGINEERING CAREERS\nBuild reliable backend services.",
        jd_document_url:
          "https://storage.example.test/job-postings/java-backend.pdf",
        requirements: [
          { name: "Java", target: "programming_language", type: "required" },
          { name: "Spring Boot", target: "framework", type: "required" },
          { name: "PostgreSQL", target: "database", type: "required" },
        ],
        already_applied: false,
        application_id: null,
      };
    }
    if (u.pathname === "/job-board") {
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
    }
  },
  selector: "main",
};
