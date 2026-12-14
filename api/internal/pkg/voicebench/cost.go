package voicebench

import "fmt"

// PriceDate and PriceSource say where the unit prices come from: the public Azure Retail Prices API
// (https://prices.azure.com/api/retail/prices), USD, region koreacentral, read on this date. Prices change;
// the report prints this line next to every cost.
const (
	PriceDate   = "2026-12-14"
	PriceSource = "Azure Retail Prices API, USD, koreacentral"
)

// Unit prices in USD.
const (
	FastTranscriptionPerHour = 0.36 // "Fast Transcription Speech To Text" (a 0.10 promo meter exists from 2026-09; list price used)
	RealtimeSTTPerHour       = 1.00 // "S1 Speech To Text"
	NeuralTTSPerMillionChars = 15.0 // "S1 Neural Text To Speech Characters"
)

// VoiceLiveTier holds the per-1,000-token prices of one Voice Live tier. The tier follows the model, not a choice.
type VoiceLiveTier struct {
	Name                    string
	SpeechIn, SpeechOut     float64 // "Standard Speech Audio Input/Output Tokens"
	LLMAudioIn, LLMAudioOut float64
	LLMTextIn, LLMTextOut   float64
}

// VoiceLiveTiers are the Retail Prices API rows on PriceDate.
var VoiceLiveTiers = map[string]VoiceLiveTier{
	"lite": {"lite", 0.015, 0.025, 0.004, 0.012, 0.00011, 0.00044},
	"std":  {"std", 0.015, 0.026, 0.011, 0.022, 0.00066, 0.00264},
	"pro":  {"pro", 0.017, 0.031, 0.032, 0.064, 0.004, 0.016},
}

// Usage is what one arm consumes.
type Usage struct {
	FastSeconds   float64
	StreamSeconds float64
	TTSChars      int
	VLAudioInTok  float64
	VLAudioOutTok float64
	VLTextInTok   float64
	VLTextOutTok  float64
}

// USD prices a usage. The Voice Live part sums the speech and the LLM audio meters, which is an upper bound
// when a native-audio model skips the separate speech meters.
func (u Usage) USD(tier VoiceLiveTier) float64 {
	return u.FastSeconds/3600*FastTranscriptionPerHour +
		u.StreamSeconds/3600*RealtimeSTTPerHour +
		float64(u.TTSChars)/1e6*NeuralTTSPerMillionChars +
		u.VLAudioInTok/1000*(tier.SpeechIn+tier.LLMAudioIn) +
		u.VLAudioOutTok/1000*(tier.SpeechOut+tier.LLMAudioOut) +
		u.VLTextInTok/1000*tier.LLMTextIn + u.VLTextOutTok/1000*tier.LLMTextOut
}

// The reference session of the spec: 5 core questions of 250 characters, 90 s of answer each, one 20 s
// clarification exchange (15 s of reply) and 500 characters of greeting and closing.
const (
	refQuestions     = 5
	refAnswerSeconds = 90.0
	refQuestionChars = 250
	refFramingChars  = 500
	refClarifyIn     = 20.0
	refClarifyOut    = 15.0
	refQuestionSecs  = 15.0
)

// SessionCosts prices the reference session per arm. inTokPerSec and outTokPerSec are the Voice Live audio
// token rates measured by the harness; with none measured the Voice Live rows are returned as zero and
// the caller prints "not measured".
func SessionCosts(tier VoiceLiveTier, inTokPerSec, outTokPerSec float64) map[string]float64 {
	answers := refQuestions * refAnswerSeconds
	chars := refQuestions*refQuestionChars + refFramingChars
	a := Usage{FastSeconds: answers, TTSChars: chars}
	a1 := Usage{StreamSeconds: answers, TTSChars: chars}
	hybrid := Usage{StreamSeconds: answers, TTSChars: chars, VLAudioInTok: refClarifyIn * inTokPerSec, VLAudioOutTok: refClarifyOut * outTokPerSec}
	spoken := refQuestions*refQuestionSecs + refClarifyOut
	full := Usage{VLAudioInTok: (answers + refClarifyIn) * inTokPerSec, VLAudioOutTok: spoken * outTokPerSec}
	return map[string]float64{"A": a.USD(tier), "A1": a1.USD(tier), "hybrid": hybrid.USD(tier), "B-full": full.USD(tier)}
}

// CallUSD estimates the price of one live call for the budget tally.
func CallUSD(kind string, audioSeconds float64, chars int) (float64, error) {
	switch kind {
	case "fast":
		return audioSeconds / 3600 * FastTranscriptionPerHour, nil
	case "stream":
		return audioSeconds / 3600 * RealtimeSTTPerHour, nil
	case "tts":
		return float64(chars) / 1e6 * NeuralTTSPerMillionChars, nil
	case "voicelive":
		// 25 tokens per audio second in and out is a deliberate overestimate, replaced by measured usage in the report.
		t := VoiceLiveTiers["std"]
		return audioSeconds * 25 / 1000 * (t.SpeechIn + t.LLMAudioIn + t.SpeechOut + t.LLMAudioOut), nil
	}
	return 0, fmt.Errorf("unknown price kind %q", kind)
}
