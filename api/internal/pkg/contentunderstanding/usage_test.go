package contentunderstanding

import (
	"reflect"
	"testing"
)

func TestUsagePerModel(t *testing.T) {
	outcome, err := decode([]byte(`{"status":"Succeeded","result":{"contents":[{"fields":{}}]},"usage":{"videoHours":0.1,"contextualizationTokens":5,
		"tokens":{"gpt-5.4-input":10,"gpt-5.4-output":3,"text-embedding-3-large-input":7}}}`))
	if err != nil {
		t.Fatal(err)
	}
	u := outcome.Result.Usage
	want := []ModelTokens{{Model: "gpt-5.4", Input: 10, Output: 3}, {Model: "text-embedding-3-large", Input: 7}}
	if !reflect.DeepEqual(u.Models, want) || u.InputTokens != 17 || u.OutputTokens != 3 {
		t.Fatalf("%+v", u)
	}
}
