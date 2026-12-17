package converter

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	_ "image/jpeg" // registers the JPEG decoder for DecodeConfig
	_ "image/png"  // registers the PNG decoder for DecodeConfig
	"io"
	"net/url"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Why a VRM upload was refused. The values are sent to the client as error.details.reason.
const (
	ReasonTooLarge          = "too_large"
	ReasonContainer         = "invalid_container"
	ReasonNotVRM            = "not_vrm"
	ReasonVRM0              = "vrm0_unsupported"
	ReasonSpecVersion       = "spec_version_unsupported"
	ReasonExternalReference = "external_reference"
	ReasonReference         = "invalid_reference"
	ReasonMissingBone       = "missing_humanoid_bone"
	ReasonTooComplex        = "too_complex"
	ReasonTextureTooLarge   = "texture_too_large"
	ReasonTextureFormat     = "texture_format_unsupported"
)

// Limits for a ready-made VRM. They are deliberately far below the file size cap: a 100 MiB file is allowed,
// but the structures a browser has to build from it are not. The JSON chunk is read whole, everything else
// is streamed.
const (
	maxVRMJSONBytes   = 4 << 20
	maxVRMNodes       = 5000
	maxVRMMeshes      = 200
	maxVRMMaterials   = 500
	maxVRMImages      = 64
	maxVRMTriangles   = 1_000_000
	maxVRMTextureSide = 4096
	maxVRMImageBytes  = 16 << 20
	maxVRMItems       = 100_000 // accessors and buffer views
)

// VRMError is a refused VRM upload. It matches ErrUnsupported.
type VRMError struct {
	Reason string
	Detail string
}

func (e *VRMError) Error() string {
	return fmt.Sprintf("%s: %s: %s", ErrUnsupported, e.Reason, e.Detail)
}

func (e *VRMError) Is(target error) bool { return target == ErrUnsupported }

func vrmFail(reason, detail string) (VRMInfo, error) {
	return VRMInfo{}, &VRMError{Reason: reason, Detail: detail}
}

// VRMInfo is what a validated upload tells the caller. Text fields are sanitized for display.
type VRMInfo struct {
	SpecVersion          string   `json:"spec_version"`
	Name                 string   `json:"name"`
	Authors              []string `json:"authors"`
	CopyrightInformation string   `json:"copyright_information"`
	LicenseURL           string   `json:"license_url"`
	AvatarPermission     string   `json:"avatar_permission"`
	CommercialUsage      string   `json:"commercial_usage"`
	CreditNotation       string   `json:"credit_notation"`
	Modification         string   `json:"modification"`
	AllowRedistribution  bool     `json:"allow_redistribution"`
	LipSync              bool     `json:"lip_sync"`
	Triangles            int      `json:"triangles"`
	Textures             int      `json:"textures"`
}

type vrmUploadDoc struct {
	Asset struct {
		Version string `json:"version"`
	} `json:"asset"`
	Nodes     []json.RawMessage `json:"nodes"`
	Materials []json.RawMessage `json:"materials"`
	Meshes    []struct {
		Primitives []struct {
			Attributes map[string]int `json:"attributes"`
			Indices    *int           `json:"indices"`
			Mode       *int           `json:"mode"`
		} `json:"primitives"`
	} `json:"meshes"`
	Accessors []struct {
		Count int `json:"count"`
	} `json:"accessors"`
	BufferViews []struct {
		Buffer     int   `json:"buffer"`
		ByteOffset int64 `json:"byteOffset"`
		ByteLength int64 `json:"byteLength"`
	} `json:"bufferViews"`
	Buffers []struct {
		URI        *string `json:"uri"`
		ByteLength int64   `json:"byteLength"`
	} `json:"buffers"`
	Images []struct {
		URI        *string `json:"uri"`
		BufferView *int    `json:"bufferView"`
	} `json:"images"`
	Extensions map[string]json.RawMessage `json:"extensions"`
}

type vrm1Extension struct {
	SpecVersion string         `json:"specVersion"`
	Meta        map[string]any `json:"meta"`
	Humanoid    struct {
		HumanBones map[string]struct {
			Node *int `json:"node"`
		} `json:"humanBones"`
	} `json:"humanoid"`
	Expressions struct {
		Preset map[string]json.RawMessage `json:"preset"`
	} `json:"expressions"`
}

// ValidateVRMUpload checks a ready-made VRM 1.0 without converting it. It reads r once, front to back: the
// GLB header and JSON chunk first (so a bad file is refused after a few bytes), then the binary chunk, of which
// only the embedded images are looked at, one at a time. size is the stored object's size; at most maxBytes.
//
// A hostile file can make this return an error but cannot make it allocate more than the JSON chunk plus one
// image. It does not require lip-sync expressions or an Avaturn skeleton: an avatar without them is accepted
// and VRMInfo.LipSync says so.
func ValidateVRMUpload(r io.Reader, size, maxBytes int64) (VRMInfo, error) {
	if size < 28 {
		return vrmFail(ReasonContainer, "file is too small to be a GLB")
	}
	if size > maxBytes {
		return vrmFail(ReasonTooLarge, fmt.Sprintf("file exceeds %d bytes", maxBytes))
	}
	r = io.LimitReader(r, size)
	var header [20]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return vrmFail(ReasonContainer, "truncated GLB header")
	}
	if string(header[:4]) != "glTF" || binary.LittleEndian.Uint32(header[4:8]) != 2 {
		return vrmFail(ReasonContainer, "not a binary glTF 2.0 file")
	}
	if int64(binary.LittleEndian.Uint32(header[8:12])) != size {
		return vrmFail(ReasonContainer, "GLB length does not match the file")
	}
	jsonLength := int64(binary.LittleEndian.Uint32(header[12:16]))
	if string(header[16:20]) != "JSON" || jsonLength <= 0 || jsonLength > maxVRMJSONBytes || jsonLength%4 != 0 || 28+jsonLength > size {
		return vrmFail(ReasonContainer, "invalid JSON chunk")
	}
	jsonChunk := make([]byte, jsonLength)
	if _, err := io.ReadFull(r, jsonChunk); err != nil {
		return vrmFail(ReasonContainer, "truncated JSON chunk")
	}
	var chunk [8]byte
	if _, err := io.ReadFull(r, chunk[:]); err != nil {
		return vrmFail(ReasonContainer, "missing binary chunk")
	}
	binLength := size - 28 - jsonLength
	if string(chunk[4:]) != "BIN\x00" || int64(binary.LittleEndian.Uint32(chunk[:4])) != binLength {
		return vrmFail(ReasonContainer, "invalid binary chunk")
	}
	var doc vrmUploadDoc
	if err := json.Unmarshal(jsonChunk, &doc); err != nil {
		return vrmFail(ReasonContainer, "malformed glTF JSON")
	}
	info, ranges, fail := inspectVRMDocument(&doc, binLength)
	if fail != nil {
		return VRMInfo{}, fail
	}
	if err := checkVRMImages(r, binLength, ranges); err != nil {
		return VRMInfo{}, err
	}
	return info, nil
}

func inspectVRMDocument(doc *vrmUploadDoc, binLength int64) (VRMInfo, [][2]int64, *VRMError) {
	refuse := func(reason, detail string) (VRMInfo, [][2]int64, *VRMError) {
		return VRMInfo{}, nil, &VRMError{Reason: reason, Detail: detail}
	}
	if doc.Asset.Version != "2.0" {
		return refuse(ReasonContainer, "glTF asset version must be 2.0")
	}
	if _, old := doc.Extensions["VRM"]; old {
		return refuse(ReasonVRM0, "VRM 0.x is not supported; export the model as VRM 1.0")
	}
	raw, ok := doc.Extensions["VRMC_vrm"]
	if !ok {
		return refuse(ReasonNotVRM, "the file has no VRMC_vrm extension")
	}
	var ext vrm1Extension
	if err := json.Unmarshal(raw, &ext); err != nil {
		return refuse(ReasonNotVRM, "VRMC_vrm extension is malformed")
	}
	if ext.SpecVersion != "1.0" {
		return refuse(ReasonSpecVersion, "only VRM specVersion 1.0 is supported")
	}
	if len(doc.Nodes) > maxVRMNodes || len(doc.Meshes) > maxVRMMeshes || len(doc.Materials) > maxVRMMaterials ||
		len(doc.Images) > maxVRMImages || len(doc.Accessors) > maxVRMItems || len(doc.BufferViews) > maxVRMItems {
		return refuse(ReasonTooComplex, "the model has too many nodes, meshes, materials, textures or buffers")
	}
	if len(doc.Meshes) == 0 {
		return refuse(ReasonNotVRM, "the model has no meshes")
	}
	if len(doc.Buffers) != 1 || doc.Buffers[0].URI != nil || doc.Buffers[0].ByteLength <= 0 || doc.Buffers[0].ByteLength > binLength {
		if len(doc.Buffers) == 1 && doc.Buffers[0].URI != nil {
			return refuse(ReasonExternalReference, "buffers must live in the GLB binary chunk")
		}
		return refuse(ReasonContainer, "a GLB has exactly one buffer inside the binary chunk")
	}
	for _, view := range doc.BufferViews {
		if view.Buffer != 0 || view.ByteOffset < 0 || view.ByteLength < 0 || view.ByteOffset+view.ByteLength > binLength {
			return refuse(ReasonReference, "a buffer view points outside the binary chunk")
		}
	}
	info := VRMInfo{SpecVersion: ext.SpecVersion, Textures: len(doc.Images)}
	for _, mesh := range doc.Meshes {
		for _, primitive := range mesh.Primitives {
			position, ok := primitive.Attributes["POSITION"]
			if !ok || position < 0 || position >= len(doc.Accessors) {
				return refuse(ReasonReference, "a primitive has no valid POSITION accessor")
			}
			count := doc.Accessors[position].Count
			if primitive.Indices != nil {
				if *primitive.Indices < 0 || *primitive.Indices >= len(doc.Accessors) {
					return refuse(ReasonReference, "a primitive points at a missing index accessor")
				}
				count = doc.Accessors[*primitive.Indices].Count
			}
			if count < 0 {
				return refuse(ReasonReference, "an accessor has a negative count")
			}
			mode := 4
			if primitive.Mode != nil {
				mode = *primitive.Mode
			}
			switch mode {
			case 4:
				info.Triangles += count / 3
			case 5, 6:
				info.Triangles += max(count-2, 0)
			}
			if info.Triangles > maxVRMTriangles {
				return refuse(ReasonTooComplex, fmt.Sprintf("the model has more than %d triangles", maxVRMTriangles))
			}
		}
	}
	ranges := make([][2]int64, 0, len(doc.Images))
	for _, img := range doc.Images {
		if img.URI != nil {
			return refuse(ReasonExternalReference, "textures must be embedded in the GLB")
		}
		if img.BufferView == nil || *img.BufferView < 0 || *img.BufferView >= len(doc.BufferViews) {
			return refuse(ReasonReference, "a texture has no embedded image data")
		}
		view := doc.BufferViews[*img.BufferView]
		ranges = append(ranges, [2]int64{view.ByteOffset, view.ByteLength})
	}
	for name := range requiredBonesSet() {
		bone, ok := ext.Humanoid.HumanBones[name]
		if !ok || bone.Node == nil || *bone.Node < 0 || *bone.Node >= len(doc.Nodes) {
			return refuse(ReasonMissingBone, "humanoid bone "+name+" is missing or points at no node")
		}
	}
	info.LipSync = true
	for _, name := range []string{"aa", "ih", "ou", "ee", "oh"} {
		if _, ok := ext.Expressions.Preset[name]; !ok {
			info.LipSync = false
		}
	}
	applyVRMMeta(&info, ext.Meta)
	return info, ranges, nil
}

func requiredBonesSet() map[string]struct{} {
	set := make(map[string]struct{}, len(requiredBones))
	for _, name := range requiredBones {
		set[name] = struct{}{}
	}
	return set
}

// checkVRMImages walks the rest of the stream (the binary chunk) and decodes only the header of each embedded
// image. Images are read one at a time, each at most maxVRMImageBytes.
func checkVRMImages(r io.Reader, binLength int64, ranges [][2]int64) error {
	slices.SortFunc(ranges, func(a, b [2]int64) int {
		if a[0] != b[0] {
			return int(a[0] - b[0])
		}
		return int(a[1] - b[1])
	})
	ranges = slices.Compact(ranges)
	var position int64
	for _, span := range ranges {
		offset, length := span[0], span[1]
		if offset < position {
			return &VRMError{Reason: ReasonReference, Detail: "embedded images overlap"}
		}
		if length > maxVRMImageBytes {
			return &VRMError{Reason: ReasonTextureTooLarge, Detail: fmt.Sprintf("an image exceeds %d bytes", maxVRMImageBytes)}
		}
		if err := discardVRM(r, offset-position); err != nil {
			return err
		}
		data := make([]byte, length)
		if _, err := io.ReadFull(r, data); err != nil {
			return &VRMError{Reason: ReasonContainer, Detail: "truncated binary chunk"}
		}
		position = offset + length
		config, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			return &VRMError{Reason: ReasonTextureFormat, Detail: "textures must be PNG or JPEG"}
		}
		if config.Width < 1 || config.Height < 1 || config.Width > maxVRMTextureSide || config.Height > maxVRMTextureSide {
			return &VRMError{Reason: ReasonTextureTooLarge, Detail: fmt.Sprintf("textures may be at most %d px per side", maxVRMTextureSide)}
		}
	}
	return discardVRM(r, binLength-position)
}

func discardVRM(r io.Reader, n int64) error {
	if _, err := io.CopyN(io.Discard, r, n); err != nil {
		return &VRMError{Reason: ReasonContainer, Detail: "truncated binary chunk"}
	}
	return nil
}

var (
	vrmAvatarPermissions = []string{"onlyAuthor", "onlyAuthorized", "everyone"}
	vrmCommercialUsages  = []string{"personalNonProfit", "personalProfit", "corporation"}
	vrmCreditNotations   = []string{"required", "unnecessary"}
	vrmModifications     = []string{"prohibited", "allowModification", "allowModificationRedistribution"}
)

func applyVRMMeta(info *VRMInfo, meta map[string]any) {
	info.Name = cleanVRMText(meta["name"], 100)
	info.CopyrightInformation = cleanVRMText(meta["copyrightInformation"], 500)
	info.LicenseURL = cleanVRMURL(meta["licenseUrl"])
	info.AvatarPermission = vrmEnum(meta["avatarPermission"], vrmAvatarPermissions)
	info.CommercialUsage = vrmEnum(meta["commercialUsage"], vrmCommercialUsages)
	info.CreditNotation = vrmEnum(meta["creditNotation"], vrmCreditNotations)
	info.Modification = vrmEnum(meta["modification"], vrmModifications)
	info.AllowRedistribution, _ = meta["allowRedistribution"].(bool)
	authors, _ := meta["authors"].([]any)
	for _, author := range authors {
		if name := cleanVRMText(author, 100); name != "" && len(info.Authors) < 10 {
			info.Authors = append(info.Authors, name)
		}
	}
}

// cleanVRMText keeps a metadata string safe to show: valid UTF-8, no control or bidirectional-override
// characters, trimmed, at most limit runes. React escapes markup; this removes what escaping does not.
func cleanVRMText(value any, limit int) string {
	text, ok := value.(string)
	if !ok || !utf8.ValidString(text) {
		return ""
	}
	text = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || (r >= 0x202A && r <= 0x202E) || (r >= 0x2066 && r <= 0x2069) || r == 0x200E || r == 0x200F {
			return -1
		}
		return r
	}, text)
	text = strings.TrimSpace(text)
	if runes := []rune(text); len(runes) > limit {
		text = string(runes[:limit])
	}
	return text
}

func cleanVRMURL(value any) string {
	text := cleanVRMText(value, 500)
	parsed, err := url.Parse(text)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return ""
	}
	return text
}

func vrmEnum(value any, allowed []string) string {
	text, _ := value.(string)
	if slices.Contains(allowed, text) {
		return text
	}
	return ""
}
