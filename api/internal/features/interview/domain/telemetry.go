package domain

import "context"

// TurnTelemetryMeta carries per-turn runtime signals (repeats, nudges, reconnects, and optional
// client-measured thinking time / hold flags) from the live WebSocket engine into the turn writer
// without widening the session storage interfaces.
type TurnTelemetryMeta struct {
	ClientThinkingMs *int32
	WasHeld          bool
	RepeatCount      int32
	NudgeCount       int32
	HadReconnect     bool
}

type turnTelemetryKey struct{}

// WithTurnTelemetry attaches runtime turn telemetry metadata to ctx.
func WithTurnTelemetry(ctx context.Context, meta TurnTelemetryMeta) context.Context {
	return context.WithValue(ctx, turnTelemetryKey{}, meta)
}

// TurnTelemetryFromContext returns any runtime turn telemetry metadata attached to ctx.
func TurnTelemetryFromContext(ctx context.Context) TurnTelemetryMeta {
	meta, _ := ctx.Value(turnTelemetryKey{}).(TurnTelemetryMeta)
	return meta
}
