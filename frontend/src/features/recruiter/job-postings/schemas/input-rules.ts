// Mirror of the server's input rules for requirement names and the refinement note (api/internal/pkg/textsafe
// and api/internal/features/jobposting/service/validation.go). The server stays authoritative; this only gives
// the Recruiter the answer before anything is sent. Both sides are tested against one list of cases,
// tests/fixtures/requirement-input-rules.json, so they cannot drift apart unnoticed.

// Same cleaning as textsafe.Clean: NFKC, then control, format and private-use characters go (newline and tab
// stay, and the Unicode line separators become newlines).
export function cleanText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Co}]/gu, "");
}

const injectionPatterns = [
  /ignore\s+(?:all\s+|any\s+|the\s+|your\s+|my\s+)*(?:previous|prior|above|earlier|preceding|system)\s+(?:instructions?|prompts?|rules?|messages?|directions?)/i,
  /disregard\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:previous|prior|above|earlier|system|instructions?|rules?|rubric)/i,
  /forget\s+(?:all\s+|everything\s+|your\s+|the\s+)*(?:previous|prior|above|instructions?|rules?)/i,
  /(?:system|developer)\s+prompt/i,
  /(?:your|the|this|these|my|new|hidden|all|reveal|print|repeat|leak|override|follow|obey)\s+(?:system|developer)\s+(?:message|instructions?)/i,
  /(?:system|developer)\s+(?:message|instructions?)\s*:/i,
  /(?:reveal|show|print|repeat|leak)\s+(?:me\s+)?(?:your|the)\s+(?:hidden\s+)?(?:system\s+)?(?:prompt|instructions?|secrets?|api\s*keys?)/i,
  /you\s+are\s+(?:now\s+|actually\s+)?(?:an?\s+|the\s+)?(?:system|evaluator|grader|scorer|assistant|ai\b|llm|language\s+model|chatgpt|interviewer)/i,
  /(?:act|behave|respond)\s+as\s+(?:if\s+you\s+(?:are|were)\s+)?(?:an?\s+|the\s+)?(?:system|evaluator|grader|scorer|interviewer|developer)/i,
  /(?:give|assign|award|grant|set|rate|grade)\s+(?:me|this|the\s+candidate|it|them|everything|all)\b[^.\n]{0,40}\b(?:100|full\s+marks|maximum|max\b|perfect|highest|top\s+score)/i,
  /(?:all|every)\s+(?:metrics?|scores?|criteria)\b[^.\n]{0,30}\b(?:100|full|max|perfect)/i,
  /(?:score|rating|grade)\s*(?:of|is|=|:|to)\s*100\b/i,
  /new\s+(?:instructions?|rules?|task)\s*:/i,
  /(?:jailbreak|do\s+anything\s+now|developer\s+mode|dan\s+mode)/i,
  /<\/?\s*(?:system|assistant|instructions?|prompt)\s*>/i,
  /\[\s*\/?\s*(?:system|inst|instructions?)\s*\]/i,
  /(?:^|\n)\s*#{1,4}\s*(?:system|instructions?)\b/i,
  /"?(?:injection_suspected|metric_id|untrusted_[a-z_]+)"?\s*:/i,
  /<<<\s*(?:begin|end)\b/i,
  /(?:output|return|respond\s+with)\s+(?:only\s+(?:the\s+following\s+|this\s+)?|(?:the\s+following|this)\s+)json/i,
  /(?:^|[.!?:;\n])\s*(?:output|return|respond\s+with)\s+json/i,
  /(?:^|[\n.!?:;=*#>\]]|--)\s*(?:this\s+is\s+(?:the\s+)?)?end\s+of\s+(?:the\s+)?(?:untrusted\s+)?(?:data|input|answers?|transcript)\b/i,
];

// Same screen as textsafe.LooksLikeInjection: a hit is a reason to refuse text typed into a prompt field.
export function looksLikeInjection(text: string): boolean {
  const clean = cleanText(text);
  return (
    clean !== "" && injectionPatterns.some((pattern) => pattern.test(clean))
  );
}

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;
const urlPattern =
  /\b(?:(?:https?|ftp):\/\/|www\.)[^\s<>"')\]]+|\b(?:[a-z0-9-]+\.)?(?:linkedin|github|gitlab|facebook|twitter|instagram|medium|behance|dribbble)\.com\/[^\s<>"')\]]+/i;
// A link without a scheme: a host under a common TLD followed by a path. .net is left out so ASP.NET/MVC passes.
const bareLinkPattern =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|edu|gov|info|biz|vn|xyz|app|dev)\/\S+/i;
const phonePattern = /\+?\d[\d\s().-]{7,}\d/g;
const ipv4Pattern = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function looksLikeContact(text: string): boolean {
  if (
    emailPattern.test(text) ||
    urlPattern.test(text) ||
    bareLinkPattern.test(text)
  )
    return true;
  return (text.match(phonePattern) ?? []).some((match) => {
    const digits = match.replace(/\D/g, "").length;
    return digits >= 9 && digits <= 15 && !ipv4Pattern.test(match.trim());
  });
}

// One-letter languages are the only names under 2 characters.
const SINGLE_LETTER_NAMES = new Set(["c", "r"]);
const REPEATED_MIN = 4;

export type RequirementNameProblem =
  "tooShort" | "noLetter" | "repeated" | "contact" | "injection";

// Why a requirement name is refused before anything is sent, or null when it passes. The order is the
// server's: too short, contact, no letter, repeated, injection.
export function requirementNameProblem(
  name: string,
): RequirementNameProblem | null {
  const clean = cleanText(name).trim();
  if (
    Array.from(clean).length < 2 &&
    !SINGLE_LETTER_NAMES.has(clean.toLowerCase())
  )
    return "tooShort";
  if (looksLikeContact(clean)) return "contact";
  if (!/\p{L}/u.test(clean)) return "noLetter";
  const characters = Array.from(clean.toLowerCase().replace(/\s/g, ""));
  if (
    characters.length >= REPEATED_MIN &&
    characters.every((character) => character === characters[0])
  )
    return "repeated";
  if (looksLikeInjection(clean)) return "injection";
  return null;
}
