const PROVIDER_LABELS: Record<string, string> = {
  azure_foundry: "Azure Foundry",
  azure_content_understanding: "Azure Content Understanding",
  azure_speech: "Azure Speech",
  azure: "Azure",
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
  groq: "Groq",
  clef: "Clef",
};

const TASK_LABELS: Record<string, string> = {
  video_analysis: "Video analysis",
  tts_interviewer: "Interviewer TTS",
  tts_voice_preview: "Voice preview TTS",
  draft_check: "Draft check",
  interview_signal: "Interview signal",
  follow_up: "Follow-up",
  question_bank: "Question bank",
  evaluation: "Evaluation",
  grade_answer: "Grade answer",
  jd_extraction: "JD extraction",
  cv_parsing: "CV parsing",
  roadmap_generation: "Roadmap generation",
};

const METER_LABELS: Record<string, string> = {
  audio_seconds: "Audio hours",
  characters: "Characters",
  input_tokens: "Input tokens",
  output_tokens: "Output tokens",
  cached_input_tokens: "Cached input tokens",
};

function humanizeSnake(value: string) {
  const words = value.trim().split(/[_-]+/).filter(Boolean);
  if (!words.length) return value;
  return words
    .map((word, index) =>
      index === 0
        ? word.charAt(0).toUpperCase() + word.slice(1)
        : word.toLowerCase(),
    )
    .join(" ");
}

export function formatProviderLabel(provider: string) {
  return PROVIDER_LABELS[provider] ?? humanizeSnake(provider);
}

export function formatTaskLabel(task: string) {
  return TASK_LABELS[task] ?? humanizeSnake(task);
}

export function formatMeterLabel(meter: string) {
  return METER_LABELS[meter] ?? humanizeSnake(meter);
}

export function formatBreakdownKey(kind: string, key: string) {
  if (!key) return key;
  if (kind === "provider") return formatProviderLabel(key);
  if (kind === "task") return formatTaskLabel(key);
  if (kind === "meter") return formatMeterLabel(key);
  return key;
}
