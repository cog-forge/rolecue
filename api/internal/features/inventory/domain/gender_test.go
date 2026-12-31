package domain

import "testing"

func TestModelGender(t *testing.T) {
	for _, tc := range []struct{ path, meta, want string }{
		{"avatars/mp-MetaPerson_Female_01.vrm", "", "female"},
		{"avatars/rb-Business_Male_01.vrm", "", "male"},
		{"avatars/9f284d04.vrm", `{"name":"AIAN F 1 Busi"}`, "female"},
		{"avatars/9f284d04.vrm", `{"name":"White M 2 Casual"}`, "male"},
		{"avatars/AvatarSample_C.vrm", `{"name":"Sample"}`, ""},
		{"avatars/Human_01.vrm", "not json", ""},
	} {
		if got := ModelGender(tc.path, []byte(tc.meta)); got != tc.want {
			t.Errorf("ModelGender(%q, %q) = %q, want %q", tc.path, tc.meta, got, tc.want)
		}
	}
}
