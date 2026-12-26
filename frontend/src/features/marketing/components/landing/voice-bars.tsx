const BARS = Array.from({ length: 22 }, (_, index) => ({
  delay: `${-((index * 137) % 90) / 100}s`,
  duration: `${0.5 + ((index * 53) % 60) / 100}s`,
}));

/** Someone talking: bars that rise and fall, each at its own pace. */
export function VoiceBars() {
  return (
    <span aria-hidden="true" className="mt-2 flex h-6 items-center gap-0.75">
      {BARS.map((bar, index) => (
        <span
          key={index}
          style={{
            animationDelay: bar.delay,
            animationDuration: bar.duration,
          }}
          className="h-3/10 w-1 rounded-sm bg-white motion-safe:animate-voice-bar"
        />
      ))}
    </span>
  );
}
