package extract

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"strings"
)

// maxDocumentXMLBytes bounds the uncompressed main part of a DOCX, so a zip bomb cannot exhaust memory.
const maxDocumentXMLBytes = 32 << 20

// docxText reads the paragraphs of word/document.xml in order. Paragraphs with a heading style become Markdown
// headings ("Heading1" → "# "), so the splitter can cut by section; everything else is a plain paragraph.
func docxText(data []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	var part *zip.File
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			part = f
			break
		}
	}
	if part == nil {
		return "", errors.New("docx has no word/document.xml")
	}
	rc, err := part.Open()
	if err != nil {
		return "", err
	}
	defer func() { _ = rc.Close() }()
	limited := &io.LimitedReader{R: rc, N: maxDocumentXMLBytes + 1}
	dec := xml.NewDecoder(limited)

	var paragraphs []string
	var cur strings.Builder
	style := ""
	inText := false
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		if limited.N <= 0 {
			return "", errors.New("docx document part is too large")
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "p":
				cur.Reset()
				style = ""
			case "pStyle":
				for _, a := range t.Attr {
					if a.Name.Local == "val" {
						style = a.Value
					}
				}
			case "t":
				inText = true
			case "tab":
				cur.WriteByte('\t')
			case "br", "cr":
				cur.WriteByte('\n')
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "t":
				inText = false
			case "p":
				if text := strings.TrimSpace(cur.String()); text != "" {
					if level := headingLevel(style); level > 0 {
						text = strings.Repeat("#", level) + " " + strings.Join(strings.Fields(text), " ")
					}
					paragraphs = append(paragraphs, text)
				}
			}
		case xml.CharData:
			if inText {
				cur.Write(t)
			}
		}
	}
	return strings.Join(paragraphs, "\n\n"), nil
}

// headingLevel maps a Word paragraph style id to a heading level: "Title" and "Heading1" to 1, up to "Heading6".
func headingLevel(style string) int {
	s := strings.ToLower(strings.ReplaceAll(style, " ", ""))
	if s == "title" {
		return 1
	}
	if strings.HasPrefix(s, "heading") && len(s) == len("heading")+1 {
		if d := s[len(s)-1]; d >= '1' && d <= '6' {
			return int(d - '0')
		}
	}
	return 0
}
