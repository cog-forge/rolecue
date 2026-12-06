package modelpreview

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"testing"

	"github.com/qmuntal/gltf"
)

func TestBuildKeepsRigAndReplacesSourceTextureAndMorphData(t *testing.T) {
	var texture bytes.Buffer
	if err := png.Encode(&texture, image.NewNRGBA(image.Rect(0, 0, 1024, 512))); err != nil {
		t.Fatal(err)
	}
	position := []byte{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}
	morph := []byte("source morph")
	doc := gltf.NewDocument()
	doc.Buffers = []*gltf.Buffer{{Data: bytes.Join([][]byte{position, morph, texture.Bytes()}, nil), ByteLength: len(position) + len(morph) + texture.Len()}}
	doc.BufferViews = []*gltf.BufferView{
		{ByteLength: len(position)},
		{ByteOffset: len(position), ByteLength: len(morph)},
		{ByteOffset: len(position) + len(morph), ByteLength: texture.Len()},
	}
	doc.Accessors = []*gltf.Accessor{
		{BufferView: gltf.Index(0), ComponentType: gltf.ComponentFloat, Count: 1, Type: gltf.AccessorVec3},
		{BufferView: gltf.Index(1), ComponentType: gltf.ComponentFloat, Count: 1, Type: gltf.AccessorVec3},
	}
	doc.Meshes = []*gltf.Mesh{{Primitives: []*gltf.Primitive{{
		Attributes: gltf.PrimitiveAttributes{"POSITION": 0},
		Targets:    []gltf.PrimitiveAttributes{{"POSITION": 1}},
	}}}}
	doc.Skins = []*gltf.Skin{{Joints: []int{0}}}
	doc.Nodes = []*gltf.Node{{Mesh: gltf.Index(0), Skin: gltf.Index(0)}}
	doc.Scenes[0].Nodes = []int{0}
	doc.Extensions = gltf.Extensions{"VRMC_vrm": json.RawMessage(`{"humanoid":{"humanBones":{"hips":{"node":0}}},"expressions":{"preset":{}}}`)}
	doc.Images = []*gltf.Image{{BufferView: gltf.Index(2), MimeType: "image/png"}}
	var original bytes.Buffer
	if err := gltf.NewEncoder(&original).Encode(doc); err != nil {
		t.Fatal(err)
	}

	preview, err := Build(original.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(preview, morph) {
		t.Fatal("preview retained the source morph bytes")
	}
	var result gltf.Document
	if err := gltf.NewDecoder(bytes.NewReader(preview)).Decode(&result); err != nil {
		t.Fatal(err)
	}
	if len(result.Skins) != 1 || result.Skins[0].Joints[0] != 0 ||
		len(result.Meshes[0].Primitives[0].Targets) != 0 || result.Accessors[1].BufferView != nil ||
		!bytes.Equal(result.Buffers[0].Data[:len(position)], position) {
		t.Fatal("preview changed the rig, removed the geometry, or retained a morph target")
	}
	vrm := result.Extensions["VRMC_vrm"].(json.RawMessage)
	if !bytes.Contains(vrm, []byte("humanoid")) || bytes.Contains(vrm, []byte("expressions")) {
		t.Fatalf("unexpected VRM extension: %s", vrm)
	}
	view := result.BufferViews[*result.Images[0].BufferView]
	config, err := png.DecodeConfig(bytes.NewReader(result.Buffers[0].Data[view.ByteOffset : view.ByteOffset+view.ByteLength]))
	if err != nil || config.Width != 512 || config.Height != 256 {
		t.Fatalf("unexpected preview texture: %+v, %v", config, err)
	}
}
