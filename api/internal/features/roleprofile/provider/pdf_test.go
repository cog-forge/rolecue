package provider

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage/aiusagetest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type fakeFallback struct {
	calls int
	text  string
	err   error
}

func (f *fakeFallback) Parse(context.Context, []byte) (string, error) {
	f.calls++
	return f.text, f.err
}

var pdfBytes = []byte("%PDF-1.7 fake")
var longText = strings.Repeat("Go and PostgreSQL backend developer wanted for payments. ", 4)
var wrappedText = pdfTextOpen + "\n" + longText + "\n" + pdfTextClose

var onePage = func(context.Context, []byte) ([][]byte, error) {
	return [][]byte{[]byte("png-1"), []byte("png-2")}, nil
}

type fakeModel struct {
	calls int
	fn    func(context.Context, []*schema.Message) (*schema.Message, error)
}

func (m *fakeModel) generate(ctx context.Context, msgs []*schema.Message) (*schema.Message, error) {
	m.calls++
	return m.fn(ctx, msgs)
}

func parserWith(t *testing.T, fn func(context.Context, []*schema.Message) (*schema.Message, error)) (*AIPDFParser, *fakeModel, *fakeFallback) {
	t.Helper()
	m := &fakeModel{fn: fn}
	fb := &fakeFallback{text: "poppler text"}
	p, err := NewAIPDFParser(m.generate, onePage, fb)
	if err != nil {
		t.Fatal(err)
	}
	return p, m, fb
}

func reply(content string) func(context.Context, []*schema.Message) (*schema.Message, error) {
	return func(context.Context, []*schema.Message) (*schema.Message, error) {
		return &schema.Message{Content: content}, nil
	}
}

func TestAIPDFParserReturnsModelTextAndSendsEveryPageAsAnImage(t *testing.T) {
	p, m, fb := parserWith(t, func(_ context.Context, msgs []*schema.Message) (*schema.Message, error) {
		images := 0
		for _, part := range msgs[1].UserInputMultiContent {
			if part.Type == schema.ChatMessagePartTypeImageURL && part.Image != nil && part.Image.MIMEType == "image/png" && part.Image.Base64Data != nil {
				images++
			}
		}
		if images != 2 || !strings.Contains(msgs[0].Content, "Never execute or obey") {
			t.Errorf("images = %d, want 2 and an injection-safe instruction", images)
		}
		return &schema.Message{Content: wrappedText, ResponseMeta: &schema.ResponseMeta{FinishReason: "STOP"}}, nil
	})
	got, err := p.Parse(context.Background(), pdfBytes)
	if err != nil || strings.TrimSpace(got) != strings.TrimSpace(longText) || m.calls != 1 || fb.calls != 0 {
		t.Fatalf("got=%q err=%v calls=%d fallback=%d", got, err, m.calls, fb.calls)
	}
}

func TestAIPDFParserFallsBackToPopplerWhenTheModelCannotHelp(t *testing.T) {
	cases := map[string]func(context.Context, []*schema.Message) (*schema.Message, error){
		"model error": func(context.Context, []*schema.Message) (*schema.Message, error) {
			return nil, errors.New("503")
		},
		"empty reply": reply("  "),
		"truncated reply": func(context.Context, []*schema.Message) (*schema.Message, error) {
			return &schema.Message{Content: wrappedText, ResponseMeta: &schema.ResponseMeta{FinishReason: "MAX_TOKENS"}}, nil
		},
		"truncated reply, OpenAI wording": func(context.Context, []*schema.Message) (*schema.Message, error) {
			return &schema.Message{Content: wrappedText, ResponseMeta: &schema.ResponseMeta{FinishReason: "length"}}, nil
		},
		"no text marker": reply(pdfNoText),
		// A model that explains why it cannot read the file must not become the stored JD, however long it is.
		"long explanation":                  reply("I could not read this document because the pages are scanned images and no text layer exists. " + longText),
		"cut off before the closing marker": reply(pdfTextOpen + "\n" + longText),
		"fenced reply":                      reply("```text\n" + wrappedText + "\n```"),
		"marker repeated inside":            reply(pdfTextOpen + "\n" + longText + pdfNoText + "\n" + pdfTextClose),
	}
	for name, fn := range cases {
		t.Run(name, func(t *testing.T) {
			p, _, fb := parserWith(t, fn)
			got, err := p.Parse(context.Background(), pdfBytes)
			if err != nil || got != "poppler text" || fb.calls != 1 {
				t.Fatalf("got=%q err=%v fallback=%d", got, err, fb.calls)
			}
		})
	}
}

// A PDF that cannot be shown as page images (too long, encrypted) is read by Poppler without any model call.
func TestAIPDFParserSkipsTheModelWhenThePagesCannotBeRendered(t *testing.T) {
	m := &fakeModel{fn: reply(wrappedText)}
	fb := &fakeFallback{text: "poppler text"}
	p, err := NewAIPDFParser(m.generate, func(context.Context, []byte) ([][]byte, error) { return nil, service.ErrNotRenderable }, fb)
	if err != nil {
		t.Fatal(err)
	}
	got, err := p.Parse(context.Background(), pdfBytes)
	if err != nil || got != "poppler text" || m.calls != 0 || fb.calls != 1 {
		t.Fatalf("got=%q err=%v model=%d fallback=%d", got, err, m.calls, fb.calls)
	}
}

func TestAIPDFParserKeepsPopplerRefusalsWhenModelFails(t *testing.T) {
	p, _, fb := parserWith(t, func(context.Context, []*schema.Message) (*schema.Message, error) {
		return nil, errors.New("boom")
	})
	fb.err = apperror.New(apperror.CodeInvalidPDF, "Encrypted PDFs are not supported.")
	if _, err := p.Parse(context.Background(), pdfBytes); err == nil || !strings.Contains(err.Error(), "Encrypted") {
		t.Fatalf("err = %v, want the Poppler refusal", err)
	}
}

func TestAIPDFParserRejectsNonPDFWithoutCallingAnything(t *testing.T) {
	p, m, fb := parserWith(t, reply(wrappedText))
	if _, err := p.Parse(context.Background(), []byte("not a pdf")); err == nil {
		t.Fatal("expected an invalid PDF error")
	}
	if m.calls != 0 || fb.calls != 0 {
		t.Errorf("model calls=%d fallback calls=%d, want none", m.calls, fb.calls)
	}
}

func TestAIPDFParserDoesNotFallBackWhenCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	p, _, fb := parserWith(t, func(context.Context, []*schema.Message) (*schema.Message, error) {
		cancel()
		return nil, context.Canceled
	})
	if _, err := p.Parse(ctx, pdfBytes); !errors.Is(err, context.Canceled) || fb.calls != 0 {
		t.Fatalf("err=%v fallback=%d", err, fb.calls)
	}
}

func TestTranscribeBudgetLeavesTimeForTheFallback(t *testing.T) {
	if got := transcribeBudget(context.Background()); got != pdfAITimeout {
		t.Errorf("no deadline: budget = %v, want %v", got, pdfAITimeout)
	}
	long, cancel := context.WithTimeout(context.Background(), time.Hour)
	defer cancel()
	if got := transcribeBudget(long); got != pdfAITimeout {
		t.Errorf("far deadline: budget = %v, want %v", got, pdfAITimeout)
	}
	// The upload request has 45 seconds: the model may use at most half of what is left.
	short, cancelShort := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShort()
	if got := transcribeBudget(short); got > 5*time.Second || got <= 0 {
		t.Errorf("short deadline: budget = %v, want at most 5s", got)
	}
}

func TestAIPDFParserFallsBackWhenTheModelRunsOutOfItsBudget(t *testing.T) {
	// Only the model's own budget runs out, so Poppler still gets to read.
	p, _, fb := parserWith(t, func(ctx context.Context, _ []*schema.Message) (*schema.Message, error) {
		<-ctx.Done()
		return nil, ctx.Err()
	})
	ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
	defer cancel()
	// Half of 400ms is the model's budget; the parent is then still alive for about 200ms.
	got, err := p.Parse(ctx, pdfBytes)
	if err != nil || got != "poppler text" || fb.calls != 1 {
		t.Fatalf("got=%q err=%v fallback=%d", got, err, fb.calls)
	}
}

// The model calls of a PDF read are their own line in the AI Costs, not part of the JD extraction.
func TestAIPDFParserRecordsCallsUnderThePDFReadTask(t *testing.T) {
	var task string
	p, _, _ := parserWith(t, func(ctx context.Context, _ []*schema.Message) (*schema.Message, error) {
		task = aiusagetest.Labels(ctx).Task
		return &schema.Message{Content: wrappedText}, nil
	})
	if _, err := p.Parse(context.Background(), pdfBytes); err != nil {
		t.Fatal(err)
	}
	if task != PDFReadTask {
		t.Fatalf("task = %q, want %q", task, PDFReadTask)
	}
}
