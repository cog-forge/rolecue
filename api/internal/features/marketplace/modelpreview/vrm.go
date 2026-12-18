// Package modelpreview derives a browser preview from a stored VRM while keeping its humanoid rig.
package modelpreview

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	"image/png"
	"slices"

	"github.com/qmuntal/gltf"
	"golang.org/x/image/draw"
)

// DefaultMaxSourceBytes is the source cap when the caller has none of its own. Production passes the upload cap
// (AVATAR_MAX_OUTPUT_BYTES) so that every model a user may upload can also be listed.
const DefaultMaxSourceBytes = 64 << 20
const MaxPreviewBytes = 12 << 20
const maxTextureSize = 512

var errUnsupported = errors.New("unsupported marketplace preview model")

// Build preserves the avatar's rig and materials, replaces embedded textures with smaller
// versions, and removes facial morph targets and any authored animations from the preview. A source over
// maxSourceBytes is refused.
func Build(source []byte, maxSourceBytes int64) ([]byte, error) {
	if !validContainer(source, maxSourceBytes) {
		return nil, errUnsupported
	}
	var doc gltf.Document
	if err := gltf.NewDecoder(bytes.NewReader(source)).Decode(&doc); err != nil {
		return nil, errUnsupported
	}
	if len(doc.Buffers) != 1 || doc.Buffers[0] == nil || doc.Buffers[0].URI != "" ||
		len(doc.Meshes) == 0 || len(doc.Skins) != 1 || len(doc.Images) > 32 ||
		(doc.Extensions["VRMC_vrm"] == nil && doc.Extensions["VRM"] == nil) {
		return nil, errUnsupported
	}
	// Compressed geometry can contain independent buffer references. Supported source avatars
	// use the core glTF buffer layout, so only the known extension requirements are carried over.
	for _, ext := range doc.ExtensionsRequired {
		if !slices.Contains([]string{"VRMC_vrm", "VRM", "KHR_materials_ior", "VRMC_materials_mtoon"}, ext) {
			return nil, errUnsupported
		}
	}
	if err := stripMotionData(&doc); err != nil {
		return nil, err
	}
	if err := rewriteBuffers(&doc); err != nil {
		return nil, err
	}
	doc.Extras = nil
	doc.Asset.Extras = nil
	var result bytes.Buffer
	if err := gltf.NewEncoder(&result).Encode(&doc); err != nil {
		return nil, err
	}
	if result.Len() > MaxPreviewBytes {
		return nil, errUnsupported
	}
	return result.Bytes(), nil
}

func validContainer(source []byte, maxSourceBytes int64) bool {
	if len(source) < 28 || int64(len(source)) > maxSourceBytes || string(source[:4]) != "glTF" ||
		binary.LittleEndian.Uint32(source[4:8]) != 2 || int(binary.LittleEndian.Uint32(source[8:12])) != len(source) {
		return false
	}
	size := int(binary.LittleEndian.Uint32(source[12:16]))
	if size <= 0 || size > 4<<20 || size%4 != 0 || size > len(source)-28 || string(source[16:20]) != "JSON" {
		return false
	}
	bin := source[20+size:]
	return string(bin[4:8]) == "BIN\x00" && int(binary.LittleEndian.Uint32(bin[:4])) == len(bin)-8
}

func stripMotionData(doc *gltf.Document) error {
	used := make(map[int]bool)
	doc.Animations = nil
	for _, mesh := range doc.Meshes {
		if mesh == nil {
			return errUnsupported
		}
		mesh.Weights, mesh.Extras = nil, nil
		for _, primitive := range mesh.Primitives {
			if primitive == nil {
				return errUnsupported
			}
			primitive.Targets = nil
			// These extensions aren't needed for the stored avatars' uncompressed geometry.
			delete(primitive.Extensions, "KHR_draco_mesh_compression")
			for _, index := range primitive.Attributes {
				used[index] = true
			}
			if primitive.Indices != nil {
				used[*primitive.Indices] = true
			}
		}
	}
	for _, node := range doc.Nodes {
		if node == nil {
			return errUnsupported
		}
		node.Weights, node.Extras = nil, nil
	}
	for _, skin := range doc.Skins {
		if skin == nil {
			return errUnsupported
		}
		if skin.InverseBindMatrices != nil {
			used[*skin.InverseBindMatrices] = true
		}
	}
	for index, accessor := range doc.Accessors {
		if accessor == nil {
			return errUnsupported
		}
		if !used[index] {
			// Keep indices stable. With no backing view, unused accessors contain no source data.
			accessor.BufferView, accessor.Sparse, accessor.ByteOffset = nil, nil, 0
			accessor.Min, accessor.Max, accessor.Extras = nil, nil, nil
		}
	}
	for _, version := range []struct{ extension, field string }{
		{"VRMC_vrm", "expressions"},
		{"VRM", "blendShapeMaster"},
	} {
		raw, ok := doc.Extensions[version.extension].(json.RawMessage)
		if !ok {
			continue
		}
		var extension map[string]json.RawMessage
		if err := json.Unmarshal(raw, &extension); err != nil || extension["humanoid"] == nil {
			return errUnsupported
		}
		delete(extension, version.field)
		doc.Extensions[version.extension] = extension
	}
	return nil
}

func rewriteBuffers(doc *gltf.Document) error {
	geometry := make(map[int]bool)
	for _, accessor := range doc.Accessors {
		if accessor.BufferView != nil {
			geometry[*accessor.BufferView] = true
		}
		if accessor.Sparse != nil {
			geometry[accessor.Sparse.Indices.BufferView] = true
			geometry[accessor.Sparse.Values.BufferView] = true
		}
	}
	textures := make(map[int]bool)
	for _, texture := range doc.Images {
		if texture == nil || texture.URI != "" || texture.BufferView == nil {
			return errUnsupported
		}
		index := *texture.BufferView
		if geometry[index] || index < 0 || index >= len(doc.BufferViews) {
			return errUnsupported
		}
		textures[index] = true
		texture.MimeType, texture.Extras = "image/png", nil
	}

	buffer := doc.Buffers[0]
	var data []byte
	for index, view := range doc.BufferViews {
		if view == nil || view.Buffer != 0 || view.ByteOffset < 0 || view.ByteLength <= 0 ||
			view.ByteOffset > len(buffer.Data) || view.ByteLength > len(buffer.Data)-view.ByteOffset ||
			view.Extensions["EXT_meshopt_compression"] != nil {
			return errUnsupported
		}
		part := buffer.Data[view.ByteOffset : view.ByteOffset+view.ByteLength]
		switch {
		case textures[index]:
			var err error
			part, err = resizeTexture(part)
			if err != nil {
				return err
			}
		case !geometry[index]:
			// Unused views may contain source expression data. Keep their slots without copying that data.
			part = []byte{0, 0, 0, 0}
			view.ByteStride, view.Target = 0, 0
		}
		if len(data)+len(part)+3 > MaxPreviewBytes {
			return errUnsupported
		}
		view.ByteOffset, view.ByteLength = len(data), len(part)
		data = append(data, part...)
		data = append(data, make([]byte, (4-len(data)%4)%4)...)
	}
	buffer.Data, buffer.ByteLength = data, len(data)
	return nil
}

func resizeTexture(data []byte) ([]byte, error) {
	info, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "png" && format != "jpeg") || info.Width < 1 || info.Height < 1 ||
		info.Width > 4096 || info.Height > 4096 {
		return nil, errUnsupported
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, errUnsupported
	}
	largest := max(info.Width, info.Height)
	if largest > maxTextureSize {
		width := max(1, info.Width*maxTextureSize/largest)
		height := max(1, info.Height*maxTextureSize/largest)
		dst := image.NewNRGBA(image.Rect(0, 0, width, height))
		draw.ApproxBiLinear.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Src, nil)
		src = dst
	}
	var output bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := encoder.Encode(&output, src); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}
