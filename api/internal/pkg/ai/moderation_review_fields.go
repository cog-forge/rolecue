package ai

import (
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
)

// comparedField is one row of the field comparison.
type comparedField struct {
	domain.FieldComparison
	// settled is true when the model reported a mismatch and the two values are the same once normalised.
	settled bool
}

type modelField struct {
	Field   string `json:"field"`
	JDValue string `json:"jd_value"`
	Result  string `json:"result"`
}

// compareFields returns every field of domain.ReviewFields, in order. The posting's value comes from the
// posting; the JD's value and the result come from the model and are corrected where the backend can tell.
func compareFields(p domain.ReviewPosting, in moderationInput, raw []json.RawMessage) []comparedField {
	fromModel := map[string]modelField{}
	for _, item := range raw {
		var f modelField
		if json.Unmarshal(item, &f) != nil {
			continue
		}
		f.Field = strings.ToLower(strings.TrimSpace(f.Field))
		if _, seen := fromModel[f.Field]; !seen {
			fromModel[f.Field] = f
		}
	}
	fields := make([]comparedField, 0, len(domain.ReviewFields))
	for _, name := range domain.ReviewFields {
		field := comparedField{FieldComparison: domain.FieldComparison{
			Field: name, PostingValue: postingValue(p, name), Result: domain.CompareUnchecked,
		}}
		// Without a JD there was nothing to compare with, whatever the model answered.
		if f, ok := fromModel[name]; ok && in.jd != "" {
			field.JDValue = cleanModelText(f.JDValue, moderationMaxFieldRunes)
			field.Result, field.settled = fieldResult(name, field.PostingValue, field.JDValue, f.Result, p.SalaryCurrency)
			// "Not stated" or "N/A" is not something the JD says.
			if field.Result == domain.CompareNotInJD && !strings.Contains(in.jd, foldQuote(field.JDValue)) {
				field.JDValue = ""
			}
		}
		fields = append(fields, field)
	}
	return fields
}

// fieldResult decides the result of one field, and whether that overruled a mismatch of the model. A match or a
// mismatch needs a JD value to show for it.
func fieldResult(field, posting, jd, result, currency string) (string, bool) {
	result = strings.ToLower(strings.TrimSpace(result))
	if jd != "" && posting != "" {
		if field == "salary" {
			switch used := currenciesIn(jd); {
			case !strings.ContainsFunc(jd, unicode.IsDigit):
				// "Negotiable" states no amount to compare with, whatever the model called it.
				return domain.CompareNotInJD, false
			case currency != "" && len(used) > 0 && !slices.Contains(used, currency):
				return domain.CompareDifferentCurrency, false
			case result == domain.CompareDifferentCurrency:
				if len(used) == 1 {
					// The JD uses the posting's own currency, so the model did not compare the amounts.
					return domain.CompareUnchecked, false
				}
				return result, false
			}
		} else if sameValue(field, posting, jd) {
			return domain.CompareMatch, result == domain.CompareMismatch
		}
	}
	switch {
	case result == domain.CompareNotInJD:
		return result, false
	case result == domain.CompareMismatch && jd != "", result == domain.CompareMatch && jd != "" && posting != "":
		return result, false
	}
	return domain.CompareUnchecked, false
}

func postingValue(p domain.ReviewPosting, field string) string {
	var value string
	switch field {
	case "title":
		value = p.Title
	case "seniority_level":
		value = p.SeniorityLevel
	case "salary":
		value = postingSalary(p)
	case "location":
		value = textOf(p.Location)
	case "employment_type":
		value = textOf(p.EmploymentType)
	case "company":
		value = textOf(p.CompanyName)
	}
	return textsafe.Truncate(strings.TrimSpace(textsafe.Clean(value)), moderationMaxTitleRunes)
}

// postingSalary writes the posting's range, such as "1000 - 2000 USD", with "?" for an amount it leaves out.
func postingSalary(p domain.ReviewPosting) string {
	if p.SalaryMin == nil && p.SalaryMax == nil {
		return ""
	}
	amount := func(v *int32) string {
		if v == nil {
			return "?"
		}
		return fmt.Sprint(*v)
	}
	return strings.TrimSpace(fmt.Sprintf("%s - %s %s", amount(p.SalaryMin), amount(p.SalaryMax), p.SalaryCurrency))
}

// sameValue reports whether the posting and the JD say the same thing in different spellings.
func sameValue(field, posting, jd string) bool {
	switch field {
	case "salary":
		return false
	case "location":
		// The form holds one place, so a JD that lists several agrees with a posting that names one of them.
		a, b := placesIn(posting), placesIn(jd)
		for place := range a {
			if !b[place] {
				return false
			}
		}
		return len(a) > 0
	case "seniority_level":
		if slices.Contains(levelsIn(jd), foldText(posting)) {
			return true
		}
	case "employment_type":
		a, b := jobTypesIn(posting), jobTypesIn(jd)
		if len(a) > 0 || len(b) > 0 {
			return slices.Equal(a, b)
		}
	}
	folded := foldText(posting)
	return folded != "" && folded == foldText(jd)
}

// foldAccents lowercases text and removes the accents, so "Đà Nẵng" becomes "da nang".
func foldAccents(text string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case unicode.Is(unicode.Mn, r):
			return -1
		case r == 'đ':
			return 'd'
		}
		return r
	}, norm.NFD.String(strings.ToLower(textsafe.Clean(text))))
}

// foldText also drops punctuation, except the signs that tell C, C++ and C# apart.
func foldText(text string) string {
	return strings.Join(strings.FieldsFunc(foldAccents(text), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '+' && r != '#'
	}), " ")
}

func compact(text string) string { return strings.ReplaceAll(foldText(text), " ", "") }

// jobTypesIn returns the employment types a text names, in a fixed order.
func jobTypesIn(text string) []string {
	text = compact(text)
	var found []string
	for _, kind := range []struct {
		name  string
		words []string
	}{
		{"full-time", []string{"fulltime", "toanthoigian"}},
		{"part-time", []string{"parttime", "banthoigian"}},
		{"freelance", []string{"freelance"}},
	} {
		if slices.ContainsFunc(kind.words, func(word string) bool { return strings.Contains(text, word) }) {
			found = append(found, kind.name)
		}
	}
	if len(found) == 0 && (strings.Contains(text, "remote") || strings.Contains(text, "tuxa")) {
		found = append(found, "remote")
	}
	return found
}

// levelWords are the ways a JD writes the built-in levels. The form has no "fresher", which is the first job after
// an internship.
var levelWords = map[string][]string{
	"intern": {"intern"}, "internship": {"intern"}, "thuc tap": {"intern"}, "thuc tap sinh": {"intern"},
	"fresher": {"intern", "junior"}, "junior": {"junior"},
	"mid": {"mid"}, "middle": {"mid"}, "mid level": {"mid"}, "midlevel": {"mid"},
	"senior": {"senior"}, "lead": {"lead"}, "leader": {"lead"}, "team lead": {"lead"}, "truong nhom": {"lead"},
	// Vietnamese job sites file everyone who is neither an intern nor a manager under "Nhân viên". Only the whole
	// value counts: a "Staff Engineer" is a level above senior.
	"nhan vien": {"junior", "mid", "senior"}, "staff": {"junior", "mid", "senior"},
}

// levelsIn returns the levels a JD value names, such as "Junior/Middle". A value with any other word in it, such
// as "2 years of experience", names none and is left to the model.
func levelsIn(text string) []string {
	var found []string
	for _, part := range strings.FieldsFunc(text, func(r rune) bool { return strings.ContainsRune("/,;|&", r) }) {
		levels, ok := levelWords[foldText(part)]
		if !ok {
			return nil
		}
		found = append(found, levels...)
	}
	return found
}

// provinces are the names, folded and without spaces, that end a Vietnamese address. Those merged in 2025 are
// kept, because JDs still use them.
var provinces = strings.Fields(`angiang bariavungtau bacgiang backan baclieu bacninh bentre binhdinh binhduong
	binhphuoc binhthuan camau cantho caobang danang daklak daknong dienbien dongnai dongthap gialai hagiang hanam
	hanoi hatinh haiduong haiphong haugiang hoabinh hochiminh hungyen khanhhoa kiengiang kontum laichau lamdong
	langson laocai longan namdinh nghean ninhbinh ninhthuan phutho phuyen quangbinh quangnam quangngai quangninh
	quangtri soctrang sonla tayninh thaibinh thainguyen thanhhoa hue tiengiang travinh tuyenquang vinhlong vinhphuc
	yenbai`)

// placeAliases are other ways to write a place, folded and without spaces.
var placeAliases = map[string]string{
	"hcm": "hochiminh", "hcmc": "hochiminh", "tphcm": "hochiminh", "saigon": "hochiminh",
	"hn": "hanoi", "vungtau": "bariavungtau", "thuathienhue": "hue",
	"remote": "remote", "tuxa": "remote", "lamviectuxa": "remote", "lamtuxa": "remote",
}

// mergedInto maps a province that ended on 1 July 2025 to the one it became part of. The posting form lists only
// the 34 provinces and cities of today, so a JD that still says "Bình Dương" matches "Hồ Chí Minh".
var mergedInto = map[string]string{
	"hagiang": "tuyenquang", "yenbai": "laocai", "backan": "thainguyen", "vinhphuc": "phutho", "hoabinh": "phutho",
	"bacgiang": "bacninh", "thaibinh": "hungyen", "haiduong": "haiphong", "hanam": "ninhbinh", "namdinh": "ninhbinh",
	"quangbinh": "quangtri", "quangnam": "danang", "kontum": "quangngai", "binhdinh": "gialai",
	"ninhthuan": "khanhhoa", "daknong": "lamdong", "binhthuan": "lamdong", "phuyen": "daklak",
	"binhduong": "hochiminh", "bariavungtau": "hochiminh", "binhphuoc": "dongnai", "longan": "tayninh",
	"soctrang": "cantho", "haugiang": "cantho", "bentre": "vinhlong", "travinh": "vinhlong",
	"tiengiang": "dongthap", "baclieu": "camau", "kiengiang": "angiang",
}

func knownPlace(name string) (string, bool) {
	if place, ok := placeAliases[name]; ok {
		name = place
	} else if !slices.Contains(provinces, name) {
		return name, false
	}
	if place, ok := mergedInto[name]; ok {
		return place, true
	}
	return name, true
}

var (
	// Two province names hold a hyphen, which otherwise separates two parts of an address.
	hyphenProvince = strings.NewReplacer("ba ria - vung tau", "ba ria vung tau", "ba ria-vung tau", "ba ria vung tau",
		"thua thien - hue", "thua thien hue", "thua thien-hue", "thua thien hue")
	numberedArea = regexp.MustCompile(`^(?:quan|q|district|dist|phuong|p|ward)\s?\d+\s*`)
	// addressDetail is a part of an address below the province: it opens with a number or such a word, or
	// ends with one in English.
	addressDetail = regexp.MustCompile(`^(?:\d|(?:quan|huyen|phuong|xa|thi xa|thi tran|duong|pho|ngo|hem|so|tang|toa|toa nha|lau|phong|lo|khu|kcn|district|ward|street|floor|building|tower|level)\b)|\b(?:district|ward|commune|street|st|road|rd|floor|building|tower|park)$`)
)

// placesIn returns the provinces or cities (or "remote") a location names. District, ward and street detail and
// the country are left out: "Quận 1, TP. Hồ Chí Minh" and "HCMC" give the same set. A part that follows the
// province and is not such detail is kept, since a Vietnamese address ends with its province: "Hà Nội, Singapore"
// stays different from "Hà Nội".
func placesIn(location string) map[string]bool {
	found, unknown := map[string]bool{}, map[string]bool{}
	for _, part := range addressParts(location) {
		part = numberedArea.ReplaceAllString(part, "")
		name := strings.ReplaceAll(part, " ", "")
		if place, ok := knownPlace(name); ok {
			if len(found) == 0 {
				clear(unknown)
			}
			found[place] = true
			continue
		}
		if name == "" || name == "vietnam" || name == "vn" || addressDetail.MatchString(part) {
			continue
		}
		unknown[name] = true
	}
	maps.Copy(found, unknown)
	return found
}

// addressParts splits a folded location at punctuation, at "and"/"or", and at the words for city and province,
// which are dropped.
func addressParts(location string) []string {
	text := hyphenProvince.Replace(strings.Join(strings.Fields(foldAccents(location)), " "))
	var parts []string
	var words []string
	end := func() {
		if len(words) > 0 {
			parts = append(parts, strings.Join(words, " "))
			words = nil
		}
	}
	text = strings.Map(func(r rune) rune {
		switch {
		case unicode.IsLetter(r), unicode.IsDigit(r):
			return r
		case r == ' ', r == '.', r == '_', r == '\'':
			return ' '
		}
		return ','
	}, text)
	tokens := strings.Fields(strings.ReplaceAll(text, ",", " , "))
	for i, token := range tokens {
		next := ""
		if i+1 < len(tokens) {
			next = tokens[i+1]
		}
		switch {
		case token == ",", token == "va", token == "and", token == "hoac", token == "or", token == "tp", token == "city", token == "province":
			end()
		case token == "thanh" && next == "pho":
			end()
		case token == "pho" && i > 0 && tokens[i-1] == "thanh":
		case token == "tinh" && (len(words) == 0 || words[len(words)-1] != "ha"):
			end()
		default:
			words = append(words, token)
		}
	}
	end()
	return parts
}

var currencyWords = []struct {
	code string
	re   *regexp.Regexp
}{
	{"USD", regexp.MustCompile(`usd|us\$|(?:^|[^a-z])\$|(?:^|[^a-z])dollars?(?:[^a-z]|$)|đô la`)},
	// "hợp đồng" is a contract, so "đồng" counts only after an amount.
	{"VND", regexp.MustCompile(`vn[dđ]|₫|triệu|(?:^|[^\p{L}])trieu|(?:\d|nghìn|ngàn|việt nam)\s*đồng|\d\s*(?:tr|đ)(?:[^\p{L}]|$)`)},
	{"other", regexp.MustCompile(`(?:^|[^a-z])(?:sgd|aud|eur|euros?|gbp|jpy|krw|cny|s\$|a\$)(?:[^a-z]|$)|[€£¥₩]`)},
}

// currenciesIn returns the currencies a salary text names; empty when it names none.
func currenciesIn(text string) []string {
	text = strings.ToLower(textsafe.Clean(text))
	var found []string
	for _, currency := range currencyWords {
		if currency.re.MatchString(text) {
			found = append(found, currency.code)
		}
	}
	return found
}
