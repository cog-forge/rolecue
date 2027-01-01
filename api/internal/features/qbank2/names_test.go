package qbank2

import "testing"

func TestCheckFieldName(t *testing.T) {
	for name, ok := range map[string]bool{
		"Client team": true, "Đội khách hàng": true, "..": false, "source": false, "Topic": false, "client TEAM 2": false,
	} {
		if err := checkFieldName(name, []string{"Client team 2"}); (err == nil) != ok {
			t.Errorf("checkFieldName(%q) error = %v, want accepted = %v", name, err, ok)
		}
	}
}

func TestOptionsAndValuesAreChecked(t *testing.T) {
	if _, err := cleanOptions([]FieldOption{{Label: "Same"}, {Label: "same"}}); err == nil {
		t.Error("two options with one name were accepted")
	}
	defs := []FieldDefinition{
		{Key: "n", Type: "number"}, {Key: "d", Type: "date"}, {Key: "u", Type: "url"},
		{Key: "m", Type: "multi_select", Options: []FieldOption{{ID: "a"}}},
	}
	for name, in := range map[string]map[string]any{
		"huge number": {"n": 1e308}, "year one": {"d": "0001-01-01"}, "far future": {"d": "9999-12-31"},
		"with a time": {"d": "2026-01-31T10:00:00Z"}, "link without a host": {"u": "http://."},
	} {
		if _, err := validateCustom(defs, in); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	out, err := validateCustom(defs, map[string]any{"n": 12.5, "d": "2026-01-31", "u": "https://go.dev/x", "m": []any{"a", "a"}})
	if err != nil {
		t.Fatal(err)
	}
	if ids := out["m"].([]string); len(ids) != 1 {
		t.Errorf("multi select = %v, want the repeat dropped", ids)
	}
}
