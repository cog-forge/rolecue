package service

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/qmuntal/gltf"
)

type previewObjects struct {
	body []byte
	read int
}

func (p *previewObjects) Download(context.Context, string) (storage.Object, error) {
	return storage.Object{Body: io.NopCloser(&countingReader{r: bytes.NewReader(p.body), n: &p.read}), Size: int64(len(p.body))}, nil
}

type countingReader struct {
	r io.Reader
	n *int
}

func (c *countingReader) Read(b []byte) (int, error) {
	n, err := c.r.Read(b)
	*c.n += n
	return n, err
}

// vrmWithPadding is a valid avatar whose unused buffer view carries padding bytes, so the source is large and the
// preview small.
func vrmWithPadding(t *testing.T, padding int) []byte {
	t.Helper()
	position := make([]byte, 12)
	doc := gltf.NewDocument()
	doc.Buffers = []*gltf.Buffer{{Data: append(position, make([]byte, padding)...)}}
	doc.Buffers[0].ByteLength = len(doc.Buffers[0].Data)
	doc.BufferViews = []*gltf.BufferView{{ByteLength: 12}, {ByteOffset: 12, ByteLength: padding}}
	doc.Accessors = []*gltf.Accessor{{BufferView: gltf.Index(0), ComponentType: gltf.ComponentFloat, Count: 1, Type: gltf.AccessorVec3}}
	doc.Meshes = []*gltf.Mesh{{Primitives: []*gltf.Primitive{{Attributes: gltf.PrimitiveAttributes{"POSITION": 0}}}}}
	doc.Skins = []*gltf.Skin{{Joints: []int{0}}}
	doc.Nodes = []*gltf.Node{{Mesh: gltf.Index(0), Skin: gltf.Index(0)}}
	doc.Scenes[0].Nodes = []int{0}
	doc.Extensions = gltf.Extensions{"VRMC_vrm": json.RawMessage(`{"humanoid":{"humanBones":{"hips":{"node":0}}}}`)}
	var out bytes.Buffer
	if err := gltf.NewEncoder(&out).Encode(doc); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestPreviewReadsAModelUpToTheConfiguredCap(t *testing.T) {
	// 70 MiB: over the old fixed 64 MiB cap, under the 100 MiB an upload may be.
	source := vrmWithPadding(t, 70<<20)

	t.Run("a 100 MiB cap builds the preview", func(t *testing.T) {
		svc := &Service{}
		objects := &previewObjects{body: source}
		svc.SetModelPreviewSource(objects, 100<<20)
		if _, err := svc.models.load(context.Background(), "avatars/big.vrm"); err != nil {
			t.Fatalf("a 70 MiB model under the upload cap could not be previewed: %v", err)
		}
	})
	t.Run("a smaller cap refuses it without reading the body", func(t *testing.T) {
		svc := &Service{}
		objects := &previewObjects{body: source}
		svc.SetModelPreviewSource(objects, 64<<20)
		if _, err := svc.models.load(context.Background(), "avatars/big.vrm"); err == nil {
			t.Fatal("a model over the cap was previewed")
		}
		if objects.read != 0 {
			t.Fatalf("read %d bytes of a model that is over the cap", objects.read)
		}
	})
}
