import { apiFor, bankOf, question, done, rubricA, postingId } from "./_d1220.mjs";
const questions = [question(1), question(2), done(3), done(4), done(5)];
const bank = bankOf(questions);
// The group header had a second row for "Select all" and a hint paragraph; it should be one compact row.
export default {
  name: "grading-group-header",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: apiFor(() => bank),
  selector: "xpath=(//section[starts-with(@aria-labelledby,'rubric-group-')])[2]",
};
