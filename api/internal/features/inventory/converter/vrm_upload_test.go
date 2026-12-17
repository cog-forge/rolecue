package converter

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"hash/crc32"
	"image"
	"image/png"
	"io"
	"strings"
	"testing"
)

// vrmFixture builds a small, valid VRM 1.0 GLB by hand so each test can break exactly one thing.
type vrmFixture struct {
	doc map[string]any
	bin []byte
}

func pngBytes(t *testing.T, width, height int) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := png.Encode(&out, image.NewNRGBA(image.Rect(0, 0, width, height))); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

// hugePNGHeader is a PNG whose header declares the given size and whose pixel data is missing: enough for
// DecodeConfig, and cheap to build.
func hugePNGHeader(width, height uint32) []byte {
	chunk := func(kind string, data []byte) []byte {
		var out bytes.Buffer
		_ = binary.Write(&out, binary.BigEndian, uint32(len(data)))
		out.WriteString(kind)
		out.Write(data)
		_ = binary.Write(&out, binary.BigEndian, crc32.ChecksumIEEE(append([]byte(kind), data...)))
		return out.Bytes()
	}
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], width)
	binary.BigEndian.PutUint32(ihdr[4:], height)
	ihdr[8], ihdr[9] = 8, 2
	return append(append([]byte("\x89PNG\r\n\x1a\n"), chunk("IHDR", ihdr)...), chunk("IEND", nil)...)
}

func newVRMFixture(t *testing.T) *vrmFixture {
	t.Helper()
	nodes := make([]any, 0, len(requiredBones))
	bones := map[string]any{}
	for i, name := range requiredBones {
		nodes = append(nodes, map[string]any{"name": name})
		bones[name] = map[string]any{"node": i}
	}
	f := &vrmFixture{doc: map[string]any{
		"asset":          map[string]any{"version": "2.0"},
		"extensionsUsed": []any{"VRMC_vrm"},
		"scenes":         []any{map[string]any{"nodes": []any{0}}},
		"nodes":          nodes,
		"meshes": []any{map[string]any{"primitives": []any{map[string]any{
			"attributes": map[string]any{"POSITION": 0}, "indices": 1,
		}}}},
		"accessors": []any{
			map[string]any{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"},
			map[string]any{"bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR"},
		},
		"bufferViews": []any{
			map[string]any{"buffer": 0, "byteOffset": 0, "byteLength": 36},
			map[string]any{"buffer": 0, "byteOffset": 36, "byteLength": 6},
		},
		"extensions": map[string]any{"VRMC_vrm": map[string]any{
			"specVersion": "1.0",
			"meta": map[string]any{
				"name": "Test Avatar", "authors": []any{"Tester"}, "licenseUrl": "https://vrm.dev/licenses/1.0/",
				"avatarPermission": "everyone", "commercialUsage": "personalNonProfit", "creditNotation": "required",
				"modification": "prohibited", "allowRedistribution": false,
			},
			"humanoid": map[string]any{"humanBones": bones},
		}},
	}}
	f.bin = make([]byte, 44)
	f.addImage(pngBytes(t, 4, 4))
	return f
}

func (f *vrmFixture) vrm() map[string]any {
	return f.doc["extensions"].(map[string]any)["VRMC_vrm"].(map[string]any)
}

// addImage appends the image to the binary chunk as a buffer view and registers an image and a texture.
func (f *vrmFixture) addImage(data []byte) int {
	offset := len(f.bin)
	f.bin = append(f.bin, data...)
	for len(f.bin)%4 != 0 {
		f.bin = append(f.bin, 0)
	}
	views := f.doc["bufferViews"].([]any)
	f.doc["bufferViews"] = append(views, map[string]any{"buffer": 0, "byteOffset": offset, "byteLength": len(data)})
	images, _ := f.doc["images"].([]any)
	f.doc["images"] = append(images, map[string]any{"bufferView": len(views), "mimeType": "image/png"})
	textures, _ := f.doc["textures"].([]any)
	f.doc["textures"] = append(textures, map[string]any{"source": len(images)})
	return len(images)
}

func (f *vrmFixture) glb(t *testing.T) []byte {
	t.Helper()
	f.doc["buffers"] = []any{map[string]any{"byteLength": len(f.bin)}}
	data, err := json.Marshal(f.doc)
	if err != nil {
		t.Fatal(err)
	}
	for len(data)%4 != 0 {
		data = append(data, ' ')
	}
	return glbBytes(data, f.bin)
}

func glbBytes(jsonChunk, bin []byte) []byte {
	var out bytes.Buffer
	out.WriteString("glTF")
	_ = binary.Write(&out, binary.LittleEndian, uint32(2))
	_ = binary.Write(&out, binary.LittleEndian, uint32(12+8+len(jsonChunk)+8+len(bin)))
	_ = binary.Write(&out, binary.LittleEndian, uint32(len(jsonChunk)))
	out.WriteString("JSON")
	out.Write(jsonChunk)
	_ = binary.Write(&out, binary.LittleEndian, uint32(len(bin)))
	out.WriteString("BIN\x00")
	out.Write(bin)
	return out.Bytes()
}

const testVRMMax = 100 << 20

func vrmReason(t *testing.T, err error) string {
	t.Helper()
	var invalid *VRMError
	if !errors.As(err, &invalid) {
		t.Fatalf("error %v is not a *VRMError", err)
	}
	if !errors.Is(err, ErrUnsupported) {
		t.Fatalf("error %v does not match ErrUnsupported", err)
	}
	return invalid.Reason
}

func TestValidateVRMUploadAcceptsMinimalVRM1(t *testing.T) {
	f := newVRMFixture(t)
	data := f.glb(t)
	info, err := ValidateVRMUpload(bytes.NewReader(data), int64(len(data)), testVRMMax)
	if err != nil {
		t.Fatal(err)
	}
	if info.SpecVersion != "1.0" || info.Name != "Test Avatar" || len(info.Authors) != 1 || info.Authors[0] != "Tester" {
		t.Fatalf("meta = %+v", info)
	}
	if info.LicenseURL != "https://vrm.dev/licenses/1.0/" || info.CommercialUsage != "personalNonProfit" || info.Modification != "prohibited" {
		t.Fatalf("licence = %+v", info)
	}
	if info.Triangles != 1 || info.Textures != 1 {
		t.Fatalf("complexity = %+v", info)
	}
	if info.LipSync {
		t.Fatal("a VRM without vowel expressions must not claim lip-sync")
	}
}

func TestValidateVRMUploadDetectsLipSync(t *testing.T) {
	f := newVRMFixture(t)
	f.vrm()["expressions"] = map[string]any{"preset": map[string]any{
		"aa": map[string]any{}, "ih": map[string]any{}, "ou": map[string]any{}, "ee": map[string]any{}, "oh": map[string]any{},
	}}
	data := f.glb(t)
	info, err := ValidateVRMUpload(bytes.NewReader(data), int64(len(data)), testVRMMax)
	if err != nil || !info.LipSync {
		t.Fatalf("info = %+v, err = %v", info, err)
	}
}

func TestValidateVRMUploadRejectsBrokenFiles(t *testing.T) {
	deleteKey := func(m map[string]any, keys ...string) {
		for _, k := range keys {
			delete(m, k)
		}
	}
	tests := []struct {
		name   string
		mutate func(f *vrmFixture)
		reason string
	}{
		{"vrm 0.x extension", func(f *vrmFixture) {
			deleteKey(f.doc["extensions"].(map[string]any), "VRMC_vrm")
			f.doc["extensions"].(map[string]any)["VRM"] = map[string]any{"exporterVersion": "UniVRM-0.99"}
		}, ReasonVRM0},
		{"plain glb without vrm", func(f *vrmFixture) { delete(f.doc, "extensions") }, ReasonNotVRM},
		{"beta spec version", func(f *vrmFixture) { f.vrm()["specVersion"] = "1.0-beta" }, ReasonSpecVersion},
		{"external image uri", func(f *vrmFixture) {
			f.doc["images"].([]any)[0].(map[string]any)["uri"] = "https://example.com/a.png"
		}, ReasonExternalReference},
		{"data uri image", func(f *vrmFixture) {
			image := f.doc["images"].([]any)[0].(map[string]any)
			delete(image, "bufferView")
			image["uri"] = "data:image/png;base64,AAAA"
		}, ReasonExternalReference},
		{"missing humanoid bone", func(f *vrmFixture) {
			delete(f.vrm()["humanoid"].(map[string]any)["humanBones"].(map[string]any), "leftHand")
		}, ReasonMissingBone},
		{"bone points at a missing node", func(f *vrmFixture) {
			f.vrm()["humanoid"].(map[string]any)["humanBones"].(map[string]any)["head"] = map[string]any{"node": 999}
		}, ReasonMissingBone},
		{"oversized texture", func(f *vrmFixture) { f.addImage(hugePNGHeader(8192, 8192)) }, ReasonTextureTooLarge},
		{"texture is not an image", func(f *vrmFixture) { f.addImage([]byte("not an image at all")) }, ReasonTextureFormat},
		{"too many textures", func(f *vrmFixture) {
			small := pngBytes(t, 2, 2)
			for range maxVRMImages {
				f.addImage(small)
			}
		}, ReasonTooComplex},
		{"too many triangles", func(f *vrmFixture) {
			f.doc["accessors"].([]any)[1].(map[string]any)["count"] = 3 * (maxVRMTriangles + 1)
		}, ReasonTooComplex},
		{"accessor points nowhere", func(f *vrmFixture) {
			f.doc["meshes"].([]any)[0].(map[string]any)["primitives"].([]any)[0].(map[string]any)["indices"] = 77
		}, ReasonReference},
		{"buffer view outside the binary chunk", func(f *vrmFixture) {
			f.doc["bufferViews"].([]any)[1].(map[string]any)["byteLength"] = 1 << 30
		}, ReasonReference},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newVRMFixture(t)
			tt.mutate(f)
			data := f.glb(t)
			_, err := ValidateVRMUpload(bytes.NewReader(data), int64(len(data)), testVRMMax)
			if err == nil {
				t.Fatal("expected an error")
			}
			if got := vrmReason(t, err); got != tt.reason {
				t.Fatalf("reason = %q, want %q (%v)", got, tt.reason, err)
			}
		})
	}
}

func TestValidateVRMUploadRejectsBufferWithURI(t *testing.T) {
	f := newVRMFixture(t)
	// glb() rebuilds "buffers", so the document is encoded by hand here.
	doc := f.doc
	doc["buffers"] = []any{map[string]any{"uri": "http://example.com/x.bin", "byteLength": len(f.bin)}}
	data, _ := json.Marshal(doc)
	for len(data)%4 != 0 {
		data = append(data, ' ')
	}
	glb := glbBytes(data, f.bin)
	_, err := ValidateVRMUpload(bytes.NewReader(glb), int64(len(glb)), testVRMMax)
	if err == nil || vrmReason(t, err) != ReasonExternalReference {
		t.Fatalf("err = %v", err)
	}
}

func TestValidateVRMUploadRejectsBadContainers(t *testing.T) {
	f := newVRMFixture(t)
	good := f.glb(t)
	with := func(edit func(b []byte) []byte) []byte { return edit(append([]byte(nil), good...)) }
	tests := []struct {
		name   string
		data   []byte
		reason string
	}{
		{"wrong magic", with(func(b []byte) []byte { copy(b, "RIFF"); return b }), ReasonContainer},
		{"glb version 1", with(func(b []byte) []byte { b[4] = 1; return b }), ReasonContainer},
		{"declared length differs from file", with(func(b []byte) []byte { b[8]++; return b }), ReasonContainer},
		{"truncated", good[:len(good)-10], ReasonContainer},
		{"empty", nil, ReasonContainer},
		{"first chunk is not json", with(func(b []byte) []byte { copy(b[16:20], "BIN\x00"); return b }), ReasonContainer},
		{"second chunk is not bin", with(func(b []byte) []byte {
			offset := 20 + int(binary.LittleEndian.Uint32(b[12:16])) + 4
			copy(b[offset:offset+4], "JSON")
			return b
		}), ReasonContainer},
		{"json chunk is not json", glbBytes([]byte("{not json}  "), make([]byte, 8)), ReasonContainer},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := ValidateVRMUpload(bytes.NewReader(tt.data), int64(len(tt.data)), testVRMMax)
			if err == nil {
				t.Fatal("expected an error")
			}
			if got := vrmReason(t, err); got != tt.reason {
				t.Fatalf("reason = %q, want %q (%v)", got, tt.reason, err)
			}
		})
	}
}

type countingReader struct {
	r io.Reader
	n int
}

func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += n
	return n, err
}

func TestValidateVRMUploadRejectsBeforeReadingTheBody(t *testing.T) {
	t.Run("oversized file is refused without reading", func(t *testing.T) {
		reader := &countingReader{r: strings.NewReader("glTF")}
		_, err := ValidateVRMUpload(reader, 101<<20, testVRMMax)
		if err == nil || vrmReason(t, err) != ReasonTooLarge || reader.n != 0 {
			t.Fatalf("err = %v, read %d bytes", err, reader.n)
		}
	})
	t.Run("bad magic stops inside the header", func(t *testing.T) {
		body := append([]byte("RIFF"), make([]byte, 10<<20)...)
		reader := &countingReader{r: bytes.NewReader(body)}
		_, err := ValidateVRMUpload(reader, int64(len(body)), testVRMMax)
		if err == nil || vrmReason(t, err) != ReasonContainer || reader.n > 64 {
			t.Fatalf("err = %v, read %d bytes", err, reader.n)
		}
	})
	t.Run("huge json chunk is refused from its length", func(t *testing.T) {
		var header bytes.Buffer
		header.WriteString("glTF")
		_ = binary.Write(&header, binary.LittleEndian, uint32(2))
		_ = binary.Write(&header, binary.LittleEndian, uint32(60<<20))
		_ = binary.Write(&header, binary.LittleEndian, uint32(50<<20))
		header.WriteString("JSON")
		body := append(header.Bytes(), make([]byte, 60<<20-header.Len())...)
		reader := &countingReader{r: bytes.NewReader(body)}
		_, err := ValidateVRMUpload(reader, int64(len(body)), testVRMMax)
		if err == nil || vrmReason(t, err) != ReasonContainer || reader.n > 64 {
			t.Fatalf("err = %v, read %d bytes", err, reader.n)
		}
	})
}

func TestValidateVRMUploadSanitizesMetadata(t *testing.T) {
	f := newVRMFixture(t)
	meta := f.vrm()["meta"].(map[string]any)
	meta["name"] = "  Evil\u202eName\x00\n" + strings.Repeat("x", 500)
	meta["authors"] = []any{"<script>alert(1)</script>", "Ok", 42}
	meta["licenseUrl"] = "javascript:alert(1)"
	meta["copyrightInformation"] = "(c)\x07 2026"
	data := f.glb(t)
	info, err := ValidateVRMUpload(bytes.NewReader(data), int64(len(data)), testVRMMax)
	if err != nil {
		t.Fatal(err)
	}
	if strings.ContainsAny(info.Name, "\u202e\x00\n") || len([]rune(info.Name)) > 100 || !strings.HasPrefix(info.Name, "EvilName") {
		t.Fatalf("name = %q", info.Name)
	}
	if info.LicenseURL != "" {
		t.Fatalf("a non-http licence link must be dropped, got %q", info.LicenseURL)
	}
	if len(info.Authors) != 2 || strings.Contains(info.CopyrightInformation, "\x07") {
		t.Fatalf("authors = %v, copyright = %q", info.Authors, info.CopyrightInformation)
	}
}

func TestValidateVRMUploadAcceptsAMissingMeta(t *testing.T) {
	f := newVRMFixture(t)
	delete(f.vrm(), "meta")
	data := f.glb(t)
	info, err := ValidateVRMUpload(bytes.NewReader(data), int64(len(data)), testVRMMax)
	if err != nil || info.Name != "" || info.LicenseURL != "" {
		t.Fatalf("info = %+v, err = %v", info, err)
	}
}
