package converter

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/qmuntal/gltf"
)

// Check the embedded configuration even in CI without Blender or private models.
func TestSurfaceProfile(t *testing.T) {
	var profile struct {
		Surfaces map[string]struct{ Roughness, Normal float64 }
	}
	if err := json.Unmarshal(profileJSON, &profile); err != nil {
		t.Fatal(err)
	}
	for _, role := range []string{"skin", "eyes", "hair", "teeth", "tongue"} {
		factors, ok := profile.Surfaces[role]
		if !ok || factors.Roughness <= 0 || factors.Roughness > 1 || factors.Normal <= 0 {
			t.Errorf("missing or invalid surface factors for %s: %+v", role, factors)
		}
	}
}

func TestExpressionProfile(t *testing.T) {
	var profile struct{ Presets map[string]map[string]float64 }
	if err := json.Unmarshal(profileJSON, &profile); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"blink", "blink_left", "blink_right", "look_left", "look_right", "look_up", "look_down", "happy", "relaxed", "angry", "sad", "surprised"} {
		if len(profile.Presets[name]) == 0 {
			t.Errorf("missing preset %s", name)
		}
	}
	rest, happy := profile.Presets["relaxed"], profile.Presets["happy"]
	for _, channel := range []string{"mouthSmile", "cheekSquintLeft", "cheekSquintRight"} {
		if rest[channel] <= 0 || rest[channel] >= happy[channel] {
			t.Errorf("resting %s should be softer than happy", channel)
		}
	}
	for name, weights := range profile.Presets {
		for channel, w := range weights {
			if w <= 0 || w > 1 || strings.HasPrefix(channel, "viseme_") {
				t.Errorf("unexpected %s bind %s=%g", name, channel, w)
			}
		}
	}
}

// Check the exported file, including the add-on's automatic expression setup.
// An upper-face bind must survive when AvatarDirector releases mouthSmile for speech.
func checkExpressionExport(t *testing.T, source, output io.ReadSeeker) {
	t.Helper()
	decode := func(r io.ReadSeeker) *gltf.Document {
		if _, err := r.Seek(0, io.SeekStart); err != nil {
			t.Fatal(err)
		}
		var doc gltf.Document
		if err := gltf.NewDecoder(r).Decode(&doc); err != nil {
			t.Fatal(err)
		}
		return &doc
	}
	src, dst := decode(source), decode(output)
	names := func(mesh *gltf.Mesh) []string {
		var extras struct{ TargetNames []string }
		raw, err := json.Marshal(mesh.Extras)
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(raw, &extras); err != nil {
			t.Fatal(err)
		}
		return extras.TargetNames
	}
	type bind struct {
		Node, Index int
		Weight      float64
	}
	type expression struct {
		Binds []bind `json:"morphTargetBinds"`
	}
	type gazeRange struct{ InputMaxValue, OutputScale float64 }
	var vrm struct {
		LookAt struct {
			Type                    string
			RangeMapHorizontalInner gazeRange
			RangeMapHorizontalOuter gazeRange
			RangeMapVerticalDown    gazeRange
			RangeMapVerticalUp      gazeRange
		}
		Expressions struct{ Custom, Preset map[string]expression }
	}
	raw, err := json.Marshal(dst.Extensions["VRMC_vrm"])
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &vrm); err != nil {
		t.Fatal(err)
	}
	if vrm.LookAt.Type != "expression" {
		t.Fatal("missing expression gaze")
	}
	look := vrm.LookAt
	for _, axis := range []gazeRange{
		look.RangeMapHorizontalInner, look.RangeMapHorizontalOuter,
		look.RangeMapVerticalDown, look.RangeMapVerticalUp,
	} {
		if axis.InputMaxValue != 30 || axis.OutputScale != 1 {
			t.Errorf("unexpected gaze range %+v", axis)
		}
	}
	type target struct{ mesh, name string }
	bindings := func(e expression) map[target]float64 {
		result := map[target]float64{}
		for _, b := range e.Binds {
			mesh := dst.Meshes[*dst.Nodes[b.Node].Mesh]
			key := target{mesh.Name, names(mesh)[b.Index]}
			if _, ok := result[key]; ok {
				t.Errorf("duplicate bind %v", key)
			}
			result[key] = b.Weight
		}
		return result
	}
	custom := make(map[string]map[target]float64)
	for name, e := range vrm.Expressions.Custom {
		custom[name] = bindings(e)
	}
	happy := bindings(vrm.Expressions.Preset["happy"])
	rest := bindings(vrm.Expressions.Preset["relaxed"])
	for _, mesh := range src.Meshes {
		for _, name := range names(mesh) {
			key := target{mesh.Name, name}
			if custom[name][key] != 1 {
				t.Errorf("lost custom channel %v", key)
			}
			if mesh.Name == "Head_Mesh" {
				switch name {
				case "mouthSmile", "cheekSquintLeft", "cheekSquintRight", "eyeSquintLeft", "eyeSquintRight":
					if rest[key] <= 0 || rest[key] >= happy[key] {
						t.Errorf("incorrect resting bind %v", key)
					}
					if happy[key] <= 0 {
						t.Errorf("missing happy bind %v", key)
					}
				}
			}
		}
	}
	for preset, channel := range vowels {
		weights := bindings(vrm.Expressions.Preset[preset])
		for _, mesh := range mouthMeshes {
			if weights[target{mesh, channel}] != 1 {
				t.Errorf("incorrect %s on %s", preset, mesh)
			}
		}
	}
}
