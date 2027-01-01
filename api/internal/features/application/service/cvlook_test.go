package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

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

func TestCheckCVText(t *testing.T) {
	svc := &Service{}
	text, readErr := "", error(nil)
	svc.cvText = func(context.Context, []byte) (string, error) { return text, readErr }
	check := func(sendAnyway bool) error { return svc.checkCVText(context.Background(), nil, sendAnyway) }

	text = "Chocolate cake: flour, sugar, cocoa"
	if err := check(false); !apperror.IsCode(err, apperror.CodeCVLooksWrong) {
		t.Errorf("a recipe: got %v, want CV_LOOKS_WRONG", err)
	}
	if err := check(true); err != nil {
		t.Errorf("a recipe sent anyway: got %v", err)
	}
	text = "Skills: Go. Education: FPT University"
	if err := check(false); err != nil {
		t.Errorf("a CV: got %v", err)
	}
	readErr = apperror.New(apperror.CodePDFNoText, "no text")
	if err := check(true); !apperror.IsCode(err, apperror.CodePDFNoText) {
		t.Errorf("a blank PDF: got %v, want PDF_NO_TEXT", err)
	}
	readErr = apperror.New(apperror.CodePDFUnavailable, "no poppler")
	if err := check(false); err != nil {
		t.Errorf("no reader installed: got %v", err)
	}
}
