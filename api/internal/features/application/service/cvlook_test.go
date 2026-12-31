package service

import "testing"

func TestLooksUnlikeCV(t *testing.T) {
	for text, want := range map[string]bool{
		"Shopping list: milk, eggs, bread":                         true,
		"Nguyễn Văn A, a@example.com. Skills: Go. Education: FPT":  false,
		"Kinh nghiệm: thực tập backend. Kỹ năng: Java, PostgreSQL": false,
		"   ": false,
	} {
		if got := looksUnlikeCV(text); got != want {
			t.Errorf("looksUnlikeCV(%q) = %v, want %v", text, got, want)
		}
	}
}
