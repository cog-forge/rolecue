package ai

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
)

func TestSameValueLocation(t *testing.T) {
	same := [][2]string{
		{"Ho Chi Minh City", "TP. Hồ Chí Minh"},
		{"HCM", "Thành phố Hồ Chí Minh"},
		{"HCMC", "Quận 1, TP.HCM"},
		{"TPHCM", "Sài Gòn"},
		{"Hồ Chí Minh", "Saigon, Vietnam"},
		{"Hồ Chí Minh", "Tầng 5, 12 Đường Hoa Mai, Phường Bến Nghé, Quận 1 TP HCM"},
		{"Hồ Chí Minh", "Địa điểm làm việc: Quận 1 Hồ Chí Minh"},
		{"Hồ Chí Minh", "12 Điện Biên Phủ, Bình Thạnh, HCM"},
		{"District 1, HCMC", "q.7 hcm"},
		{"Hà Nội", "Cầu Giấy District, Hanoi"},
		{"HN", "Tòa nhà Keangnam, Nam Từ Liêm, Hà Nội, Việt Nam"},
		{"Hà Nội", "hà nội (Quận Cầu Giấy)"},
		{"Đà Nẵng", "Da Nang City"},
		{"Tỉnh Bình Dương", "Thuận An, Binh Duong Province"},
		{"Hà Tĩnh", "tỉnh Ha Tinh"},
		{"Vũng Tàu", "Bà Rịa - Vũng Tàu"},
		{"Hồ Chí Minh", "KCN VSIP, Thuận An, Bình Dương"},
		{"Hồ Chí Minh", "Vũng Tàu"},
		{"Đà Nẵng", "Tam Kỳ, tỉnh Quảng Nam"},
		{"Remote", "Làm việc từ xa"},
		{"Từ xa", "remote"},
		{"Hà Nội, Hồ Chí Minh", "HCM và Hanoi"},
		{"Singapore", "SINGAPORE"},
	}
	for _, pair := range same {
		if !sameValue("location", pair[0], pair[1]) || !sameValue("location", pair[1], pair[0]) {
			t.Errorf("%q and %q are the same place: %v, %v", pair[0], pair[1], placesIn(pair[0]), placesIn(pair[1]))
		}
	}
	// The form takes one place, so one of the JD's places is enough. The other way round it is not.
	oneOfSeveral := [][2]string{
		{"Hồ Chí Minh", "Hồ Chí Minh (2 Tản Viên, Phường Tân Sơn Hòa); Đà Nẵng (346 Đường 2/9)"},
		{"Đà Nẵng", "Hồ Chí Minh, Đà Nẵng"},
		{"Hà Nội", "Hà Nội, Singapore"},
		{"Hà Nội", "Hà Nội (hybrid)"},
	}
	for _, pair := range oneOfSeveral {
		if !sameValue("location", pair[0], pair[1]) || sameValue("location", pair[1], pair[0]) {
			t.Errorf("%q is one of the places in %q", pair[0], pair[1])
		}
	}
	different := [][2]string{
		{"Hồ Chí Minh", "Hà Nội"},
		{"Hồ Chí Minh, Hà Nội", "Hồ Chí Minh"},
		{"Cần Thơ", "Hồ Chí Minh; Đà Nẵng"},
		{"Hà Nội", "Remote"},
		{"Hà Nội", "Hà Nam"},
		{"Đồng Nai", "Bình Dương"},
		{"Quận 1", "Quận 3"},
		{"Đà Nẵng", "Đường Đà Nẵng, Hải Phòng"},
		{"", ""},
	}
	for _, pair := range different {
		if sameValue("location", pair[0], pair[1]) {
			t.Errorf("%q and %q are different places", pair[0], pair[1])
		}
	}
}

// Every province a JD can name leads to one of the 34 the posting form offers.
func TestMergedProvincesLeadToTheProvincesOfToday(t *testing.T) {
	today := map[string]bool{}
	for _, name := range provinces {
		place, ok := knownPlace(name)
		if !ok {
			t.Errorf("%s is not known", name)
		}
		if _, merged := mergedInto[place]; merged {
			t.Errorf("%s leads to %s, which was merged too", name, place)
		}
		today[place] = true
	}
	if len(today) != 34 {
		t.Errorf("%d provinces, want 34: %v", len(today), today)
	}
}

func TestSameValueOtherFields(t *testing.T) {
	tests := []struct {
		field, posting, jd string
		want               bool
	}{
		{"employment_type", "Full-time", "Toàn thời gian", true},
		{"employment_type", "full_time", "Fulltime, hợp đồng 12 tháng", true},
		{"employment_type", "Part-time", "Làm bán thời gian", true},
		{"employment_type", "Freelance", "FREELANCER", true},
		{"employment_type", "Remote", "Từ xa", true},
		{"employment_type", "Full-time", "Full-time, remote", true},
		{"employment_type", "Internship", "internship", true},
		{"employment_type", "Full-time", "Bán thời gian", false},
		{"employment_type", "Full-time", "Full-time hoặc part-time", false},
		{"employment_type", "Full-time", "Hợp đồng 12 tháng", false},
		{"title", "Kỹ sư Backend", "KY SU  backend", true},
		{"title", "C++ Developer", "C# Developer", false},
		{"title", "C Developer", "C++ Developer", false},
		{"seniority_level", "junior", "Junior", true},
		{"seniority_level", "junior", "Senior", false},
		{"seniority_level", "mid", "Nhân viên", true},
		{"seniority_level", "intern", "Nhân viên", false},
		{"seniority_level", "lead", "Nhân viên", false},
		{"seniority_level", "senior", "Middle/Senior", true},
		{"seniority_level", "junior", "Fresher", true},
		{"seniority_level", "intern", "Thực tập sinh", true},
		{"seniority_level", "mid", "Staff Engineer", false},
		{"seniority_level", "junior", "Junior, 5 years of experience", false},
		{"company", "Sao Mai Software", "SAO MAI SOFTWARE.", true},
		{"company", "Sao Mai Software", "Sao Hôm Software", false},
		{"company", "", "", false},
		{"salary", "1000 - 2000 USD", "1000 - 2000 USD", false}, // amounts are left to the model
	}
	for _, tc := range tests {
		if got := sameValue(tc.field, tc.posting, tc.jd); got != tc.want {
			t.Errorf("sameValue(%s, %q, %q) = %v, want %v", tc.field, tc.posting, tc.jd, got, tc.want)
		}
	}
}

func TestCurrenciesIn(t *testing.T) {
	tests := map[string][]string{
		"1000 - 2000 USD":                     {"USD"},
		"$1,000 - $2,000":                     {"USD"},
		"US$1000":                             {"USD"},
		"15.000.000 - 22.000.000 VND/tháng":   {"VND"},
		"15 - 22 triệu":                       {"VND"},
		"15tr-20tr":                           {"VND"},
		"20.000.000đ":                         {"VND"},
		"20.000.000 đồng":                     {"VND"},
		"20.000.000 ₫":                        {"VND"},
		"1000 USD (khoảng 25 triệu)":          {"USD", "VND"},
		"S$5000":                              {"other"},
		"3000 EUR":                            {"other"},
		"€3000":                               {"other"},
		"Thỏa thuận":                          nil,
		"Theo hợp đồng":                       nil,
		"Lương cạnh tranh, trao đổi sau":      nil,
		"1000 - 2000":                         nil,
		"negotiable, European-style benefits": nil,
	}
	for text, want := range tests {
		if got := currenciesIn(text); !slices.Equal(got, want) {
			t.Errorf("currenciesIn(%q) = %v, want %v", text, got, want)
		}
	}
}

func rawFields(t *testing.T, fields ...modelField) []json.RawMessage {
	t.Helper()
	out := make([]json.RawMessage, len(fields))
	for i, field := range fields {
		raw, err := json.Marshal(field)
		if err != nil {
			t.Fatal(err)
		}
		out[i] = raw
	}
	return out
}

func TestCompareFieldsAlwaysReturnsEveryField(t *testing.T) {
	p := samplePosting()
	raw := append(rawFields(t,
		modelField{Field: "company", JDValue: "Sao Mai Software", Result: "match"},
		modelField{Field: " Title ", JDValue: "Go Lead", Result: "MISMATCH"},
		modelField{Field: "title", JDValue: "Junior Go Developer", Result: "match"},
		modelField{Field: "perks", JDValue: "Free lunch", Result: "match"},
	), json.RawMessage(`"junk"`), json.RawMessage(`{"field":["location"]}`))
	got := compareFields(p, buildModerationInput(p), raw)
	want := []domain.FieldComparison{
		{Field: "title", PostingValue: "Junior Go Developer", JDValue: "Go Lead", Result: domain.CompareMismatch},
		{Field: "seniority_level", PostingValue: "junior", Result: domain.CompareUnchecked},
		{Field: "salary", PostingValue: "15000000 - 22000000 VND", Result: domain.CompareUnchecked},
		{Field: "location", PostingValue: "Ho Chi Minh City", Result: domain.CompareUnchecked},
		{Field: "employment_type", PostingValue: "Full-time", Result: domain.CompareUnchecked},
		{Field: "company", PostingValue: "Sao Mai Software", JDValue: "Sao Mai Software", Result: domain.CompareMatch},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d fields, want %d", len(got), len(want))
	}
	for i := range want {
		if got[i].FieldComparison != want[i] {
			t.Errorf("field %d = %+v, want %+v", i, got[i].FieldComparison, want[i])
		}
	}
}

func TestCompareFieldsWithoutJD(t *testing.T) {
	p := samplePosting()
	p.RawText = nil
	for _, field := range compareFields(p, buildModerationInput(p), rawFields(t, modelField{Field: "company", JDValue: "Sao Mai Software", Result: "match"})) {
		if field.Result != domain.CompareUnchecked || field.JDValue != "" {
			t.Errorf("%s = %+v, want unchecked without a JD", field.Field, field.FieldComparison)
		}
	}
}

func TestFieldResult(t *testing.T) {
	tests := []struct {
		name, field, posting, jd, result string
		want                             string
		settled                          bool
	}{
		{"alias overrules a mismatch", "location", "Ho Chi Minh City", "TP.HCM", "mismatch", domain.CompareMatch, true},
		{"agreed match", "location", "Ho Chi Minh City", "TP.HCM", "match", domain.CompareMatch, false},
		{"found although the model missed it", "location", "Ho Chi Minh City", "TP.HCM", "not_in_jd", domain.CompareMatch, false},
		{"real mismatch", "location", "Hà Nội", "TP.HCM", "mismatch", domain.CompareMismatch, false},
		{"mismatch without a value", "location", "Hà Nội", "", "mismatch", domain.CompareUnchecked, false},
		{"match without a value", "location", "Hà Nội", "", "match", domain.CompareUnchecked, false},
		{"posting leaves it out", "location", "", "TP.HCM", "mismatch", domain.CompareMismatch, false},
		{"nothing to match on the posting", "location", "", "TP.HCM", "match", domain.CompareUnchecked, false},
		{"not in the JD", "location", "Hà Nội", "", "not_in_jd", domain.CompareNotInJD, false},
		{"unknown result", "location", "Hà Nội", "TP.HCM", "equal", domain.CompareUnchecked, false},
		{"currency only fits salary", "location", "Hà Nội", "TP.HCM", "different_currency", domain.CompareUnchecked, false},
		{"job type", "employment_type", "Full-time", "Toàn thời gian", "mismatch", domain.CompareMatch, true},
		{"other currency called mismatch", "salary", "1000 - 2000 USD", "25 - 50 triệu", "mismatch", domain.CompareDifferentCurrency, false},
		{"other currency called match", "salary", "1000 - 2000 USD", "25 - 50 triệu", "match", domain.CompareDifferentCurrency, false},
		{"both currencies are not clear", "salary", "1000 - 2000 USD", "1000 USD (25 triệu)", "match", domain.CompareMatch, false},
		{"same currency called different", "salary", "1000 - 2000 USD", "$1000 - $2000", "different_currency", domain.CompareUnchecked, false},
		{"no currency in the JD", "salary", "1000 - 2000 USD", "3000", "mismatch", domain.CompareMismatch, false},
		{"negotiable", "salary", "1000 - 2000 USD", "Thỏa thuận", "not_in_jd", domain.CompareNotInJD, false},
		{"negotiable called match", "salary", "1000 - 2000 USD", "Thỏa thuận theo năng lực", "match", domain.CompareNotInJD, false},
		{"negotiable called mismatch", "salary", "1000 - 2000 USD", "Negotiable (USD)", "mismatch", domain.CompareNotInJD, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, settled := fieldResult(tc.field, tc.posting, tc.jd, tc.result, "USD")
			if got != tc.want || settled != tc.settled {
				t.Errorf("fieldResult() = %s, %v, want %s, %v", got, settled, tc.want, tc.settled)
			}
		})
	}
}

func TestCompareFieldsClearsPlaceholders(t *testing.T) {
	p := samplePosting()
	p.RawText = ptr("Junior Go Developer. Lương: thỏa thuận.")
	got := compareFields(p, buildModerationInput(p), rawFields(t,
		modelField{Field: "salary", JDValue: "Thỏa thuận", Result: "not_in_jd"},
		modelField{Field: "location", JDValue: "not stated", Result: "not_in_jd"}))
	if got[2].JDValue != "Thỏa thuận" || got[3].JDValue != "" {
		t.Errorf("salary = %q, location = %q", got[2].JDValue, got[3].JDValue)
	}
}

func TestPostingSalary(t *testing.T) {
	low, high := ptr(int32(1000)), ptr(int32(2000))
	for want, p := range map[string]domain.ReviewPosting{
		"1000 - 2000 USD": {SalaryMin: low, SalaryMax: high, SalaryCurrency: "USD"},
		"1000 - ? USD":    {SalaryMin: low, SalaryCurrency: "USD"},
		"? - 2000 USD":    {SalaryMax: high, SalaryCurrency: "USD"},
		"":                {SalaryCurrency: "USD"},
	} {
		if got := postingSalary(p); got != want {
			t.Errorf("postingSalary() = %q, want %q", got, want)
		}
	}
}
