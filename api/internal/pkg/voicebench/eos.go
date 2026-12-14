package voicebench

import "math"

// SpeechSpan finds where speech starts and ends in a clip, in milliseconds from the clip start.
// The rule is fixed so every arm shares one definition: 20 ms frames, a frame is speech when its RMS is
// within 35 dB of the clip's loudest frame, start is the first such frame and end the end of the last one.
// ok is false for a silent clip.
func SpeechSpan(a Audio) (startMs, endMs int64, ok bool) {
	const frameMs = 20
	frames := a.rmsFrames(frameMs)
	peak := 0.0
	for _, f := range frames {
		peak = math.Max(peak, f)
	}
	if peak == 0 {
		return 0, 0, false
	}
	threshold := peak * math.Pow(10, -35.0/20)
	first, last := -1, -1
	for i, f := range frames {
		if f >= threshold {
			if first < 0 {
				first = i
			}
			last = i
		}
	}
	return int64(first * frameMs), int64((last + 1) * frameMs), true
}
