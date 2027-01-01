package service

import "testing"

func TestPreferredNames(t *testing.T) {
	jd := `Senior Backend Engineer
Requirements:
- Go and PostgreSQL
- Payment reconciliation

Nice to have:
- PCI DSS
- Redis and Go tooling
Benefits
- Kafka training`
	got := preferredNames([]string{"PCI DSS", "Redis", "Go", "PostgreSQL", "Kafka", "Payment reconciliation"}, jd)
	for name, want := range map[string]bool{"pci dss": true, "redis": true, "go": false, "postgresql": false, "kafka": false, "payment reconciliation": false} {
		if got[name] != want {
			t.Errorf("%s preferred = %v, want %v", name, got[name], want)
		}
	}
	mixed := preferredNames([]string{"PostgreSQL", "Kafka"}, "Must know PostgreSQL, knowledge of Kafka is a plus.")
	if mixed["postgresql"] || !mixed["kafka"] {
		t.Errorf("mixed sentence: got %v", mixed)
	}
	for _, jd := range []string{
		"Nice to have\n- Redis\nMô tả công việc\n- Vận hành Kafka",
		"## Nice-to-have skills:\n- Redis\nMinimum Qualifications\n- Kafka",
	} {
		got := preferredNames([]string{"Redis", "Kafka"}, jd)
		if !got["redis"] || got["kafka"] {
			t.Errorf("%q: got %v", jd, got)
		}
	}
	for _, inline := range []string{
		"You know Go. Nice to have: PCI DSS, Terraform.",
		"You know Go.\nExperience with PCI DSS is a plus.",
		"Yêu cầu Go.\nĐiểm cộng: PCI DSS",
	} {
		got := preferredNames([]string{"PCI DSS", "Go"}, inline)
		if !got["pci dss"] || got["go"] {
			t.Errorf("%q: got %v", inline, got)
		}
	}
}
