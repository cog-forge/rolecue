package service

import (
	"context"
	"crypto/sha256"
	"time"

	"github.com/jellydator/ttlcache/v3"
)

const (
	// pdfReadTimeout bounds one read of a JD PDF. The parser gives the model at most half of it and keeps the
	// rest for Poppler, and Create and Update, which read on a memo miss, have 45 seconds for the whole request.
	pdfReadTimeout = 40 * time.Second
	// pdfTextTTL covers the time a Recruiter takes between the upload and the save of the posting.
	pdfTextTTL = 6 * time.Hour
	// pdfTextCapacity bounds the memo: a JD text is at most 20,000 characters.
	pdfTextCapacity = 512
)

// pdfTexts remembers the text read from each PDF, by the SHA-256 of its bytes. The upload reads the PDF with the
// model; Create and Update read the stored PDF again and find the same bytes here, so the model is paid once per
// file and the posting keeps the text the Recruiter reviewed. The key is the content, never the document ID, so
// the stored text still always comes from the PDF the Admin will see. A miss (another instance, a restart, an
// expired entry) reads the file again.
type pdfTexts struct {
	cache *ttlcache.Cache[[sha256.Size]byte, string]
}

func newPDFTexts() pdfTexts {
	return pdfTexts{cache: ttlcache.New(
		ttlcache.WithTTL[[sha256.Size]byte, string](pdfTextTTL),
		ttlcache.WithCapacity[[sha256.Size]byte, string](pdfTextCapacity),
		ttlcache.WithDisableTouchOnHit[[sha256.Size]byte, string](),
	)}
}

// read returns the remembered text of data, or parses it and remembers a successful result.
func (t pdfTexts) read(ctx context.Context, data []byte, parse func(context.Context, []byte) (string, error)) (string, error) {
	key := sha256.Sum256(data)
	if item := t.cache.Get(key); item != nil {
		return item.Value(), nil
	}
	ctx, cancel := context.WithTimeout(ctx, pdfReadTimeout)
	defer cancel()
	text, err := parse(ctx, data)
	if err != nil {
		return "", err
	}
	t.cache.Set(key, text, ttlcache.DefaultTTL)
	return text, nil
}
