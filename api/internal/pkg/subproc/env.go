// Package subproc builds scrubbed environments for child processes that handle untrusted files,
// so credential-bearing API variables (DATABASE_URL, LLM keys, PayOS secrets) are never inherited.
package subproc

import "os"

var minimalEnvKeys = []string{"PATH", "LANG", "TMPDIR", "TEMP", "TMP", "SYSTEMROOT"}

// MinimalEnv returns an allow-listed subprocess environment with only OS/locale essentials plus
// any caller-provided KEY=VALUE overrides.
func MinimalEnv(extra ...string) []string {
	env := make([]string, 0, len(minimalEnvKeys)+len(extra))
	for _, key := range minimalEnvKeys {
		if value, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+value)
		}
	}
	return append(env, extra...)
}
