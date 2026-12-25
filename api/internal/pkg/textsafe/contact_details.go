package textsafe

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// maxContactExcerpt is the longest excerpt FindContactDetails returns, in characters.
const maxContactExcerpt = 80

// FindContactDetails returns up to max short excerpts of a job description (Vietnamese or English) that look
// like contact details: e-mail addresses, also written as "hr (at) company dot com" or "hr a còng abc chấm
// com"; links and bare hosts with a path; phone numbers; and chat accounts ("Zalo: Sao Mai HR"). They come
// in the order of the text, trimmed and without duplicates.
//
// It is a screen that only feeds a warning, so it leaves out what a JD says about the work itself: amounts,
// tax codes, dates, technology names ("ASP.NET/MVC") and phrases such as "integrate the Zalo API". It is
// separate from LooksLikeContact, which refuses a short label and must stay strict.
func FindContactDetails(text string, max int) []string {
	if max <= 0 || text == "" {
		return nil
	}
	text = Clean(text)
	var spans []contactSpan
	for _, find := range []func(string) []contactSpan{findEmails, findLinks, findPhones, findChatAccounts} {
		spans = append(spans, find(text)...)
	}
	slices.SortFunc(spans, func(a, b contactSpan) int {
		if a.start != b.start {
			return a.start - b.start
		}
		return b.end - a.end
	})
	var found []string
	seen := map[string]bool{}
	covered := 0
	for _, span := range spans {
		if len(found) == max {
			break
		}
		// A part of an excerpt already taken, such as the number in "Zalo: 0912 345 678".
		if span.start < covered {
			continue
		}
		covered = span.end
		excerpt := strings.Join(strings.Fields(text[span.start:span.end]), " ")
		excerpt = strings.TrimSpace(Truncate(strings.Trim(excerpt, ".,;:!?'\"-– "), maxContactExcerpt))
		key := strings.Map(lettersAndDigits, strings.ToLower(excerpt))
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		found = append(found, excerpt)
	}
	return found
}

// contactSpan is one match, as byte offsets in the cleaned text.
type contactSpan struct{ start, end int }

func lettersAndDigits(r rune) rune {
	if unicode.IsLetter(r) || unicode.IsDigit(r) {
		return r
	}
	return -1
}

// contactTLDs are the endings that make "name.ending" a host. A list, not "any letters": a PDF often loses
// the space after a full stop ("skills.Java/Kotlin"), and names such as Node.js look the same.
const contactTLDs = `(?:com|net|org|edu|gov|info|biz|vn|io|co|me|ly|gl|gle|app|dev|xyz|site|online|asia|ai|cc|tv|sg|jp|kr|cn|hk|tw|uk|eu|au|de|fr|example)`

// The pieces of a disguised e-mail address: "(at)", "[a]", "a còng" for the at sign, "dot", "(.)", "chấm" for
// the dot. A plain " at " counts only when every dot is spelled out too, as in "hr at company dot com".
const (
	emailLocal = `[a-z0-9][a-z0-9._%+\-]*`
	hostLabel  = `[a-z0-9\-]+`
	atSign     = `(?:[ \t]{0,2}@[ \t]{0,2}` +
		`|[ \t]{0,2}[(\[{<][ \t]{0,2}(?:@|at|a|(?:a[ \t\-]{0,2})?c[oò]ng)[ \t]{0,2}[)\]}>][ \t]{0,2}` +
		`|[ \t]{1,2}a[ \t\-]{0,2}c[oò]ng[ \t]{1,2})`
	spelledDot = `(?:[ \t]{0,2}[(\[{<][ \t]{0,2}(?:\.|dot|ch[aấ]m)[ \t]{0,2}[)\]}>][ \t]{0,2}|[ \t]{1,2}(?:dot|ch[aấ]m)[ \t]{1,2})`
)

var (
	contactEmailRe   = regexp.MustCompile(`(?i)` + emailLocal + `@(?:` + hostLabel + `\.)+[a-z]{2,}`)
	disguisedEmailRe = regexp.MustCompile(`(?i)` + emailLocal + atSign + `((?:` + hostLabel + `(?:\.|` + spelledDot + `))+` + contactTLDs + `)\b`)
	spokenEmailRe    = regexp.MustCompile(`(?i)` + emailLocal + `[ \t]{1,2}at[ \t]{1,2}(?:` + hostLabel + spelledDot + `)+` + contactTLDs + `\b`)
)

func findEmails(text string) []contactSpan {
	spans := matchSpans(contactEmailRe, text)
	spans = append(spans, matchSpans(spokenEmailRe, text)...)
	for _, m := range disguisedEmailRe.FindAllStringSubmatchIndex(text, -1) {
		// "Skills: (a) ASP.NET" is a list, not an address.
		if !isProductHost(text[m[2]:m[3]]) {
			spans = append(spans, contactSpan{m[0], m[1]})
		}
	}
	return spans
}

var (
	contactURLRe = regexp.MustCompile(`(?i)\bhttps?://[^\s<>"']+|\bwww\.[a-z0-9][^\s<>"']*`)
	// contactPathRe is a host with a path but no scheme: forms.gle/abc123, saomai.vn/tuyen-dung. The second
	// group of hosts are shorteners whose ending is not in contactTLDs, because it is also a common word.
	contactPathRe = regexp.MustCompile(`(?i)\b((?:` + hostLabel + `\.)+` + contactTLDs +
		`|linktr\.ee|lnkd\.in|youtu\.be|rb\.gy|is\.gd|v\.gd|s\.id|notion\.so)/[a-z0-9_@?#=%~\-][^\s<>"']*`)
	// productHosts are products named like a host; "Monday.com/Jira" lists tools.
	productHosts = map[string]bool{
		"asp.net": true, "vb.net": true, "ado.net": true, "ml.net": true, "socket.io": true, "draw.io": true,
		"monday.com": true, "make.com": true, "booking.com": true,
	}
)

// isProductHost reports whether host is a product or technology name. ".NET" in capitals is always the
// platform (Akka.NET/Orleans); a link writes .net.
func isProductHost(host string) bool {
	return productHosts[strings.ToLower(host)] || strings.HasSuffix(host, ".NET") || strings.HasSuffix(host, ".Net")
}

func findLinks(text string) []contactSpan {
	spans := matchSpans(contactURLRe, text)
	for _, m := range contactPathRe.FindAllStringSubmatchIndex(text, -1) {
		if !isProductHost(text[m[2]:m[3]]) {
			spans = append(spans, contactSpan{m[0], m[1]})
		}
	}
	// Drop what follows the link in the sentence.
	for i, span := range spans {
		spans[i].end = span.start + len(strings.TrimRight(text[span.start:span.end], ".,;:!?)]}…"))
	}
	return spans
}

const (
	// phoneDigit is one more digit of a number, after at most three separators: "0912 - 345", "(028) 3812".
	phoneDigit = `(?:[ \t.\-–‐()]{0,3}\d)`
	// nationalNumber is a Vietnamese number without its leading 0: 9 digits for a mobile, 10 for a landline.
	nationalNumber = `(?:[35789]` + phoneDigit + `{8}|2` + phoneDigit + `{9})`
	// labelledNumber is any number long enough for a phone, for text that already said it is one.
	labelledNumber = `\+?\(?\d` + phoneDigit + `{7,14}`
	notInWord      = `(?:^|[^\p{L}\p{N}])`
)

var (
	// The 0 and the next digit stay together, so the range "0 - 300.000.000" is not a number.
	vnPhoneRe = regexp.MustCompile(`0` + nationalNumber +
		`|(?:(?:\+|00)[ \t]?84|\([ \t]?\+?84[ \t]?\))[ \t.\-–‐()]{0,3}(?:0[ \t.\-–‐()]{0,3})?` + nationalNumber +
		`|84[35789]\d{8}`)
	// "1900 1234" alone could be anything, so a service number needs its label.
	hotlineRe = regexp.MustCompile(`(?i)` + notInWord + `((?:hotline|tổng đài|tong dai)[^\d\n]{0,30}1[89]00(?:[ .\-]?[\dx]){4,6}` +
		`|(?:liên hệ|lien he|điện thoại|dien thoai|phone|tel|sđt|sdt|đt|lh)[^\p{L}\p{N}\n]{0,4}1[89]00(?:[ .\-]?[\dx]){4,6})`)
	labelledPhoneRe = regexp.MustCompile(`(?i)` + notInWord +
		`((?:hotline|phone|telephone|tel|fax|sđt|sdt|đt|điện thoại|dien thoai)[^\p{L}\p{N}\n+(]{0,4}(` + labelledNumber + `))`)

	// A tax or company code (0312345678, 0312345678-001) has the shape of a mobile number, and so has a bank
	// account: the label in front of it tells.
	codeLabelRe = regexp.MustCompile(`(?i)(?:\bmst|mã số thuế|ma so thue|mã số doanh nghiệp|mã số dn|\bmsdn|đkkd|đkdn|` +
		`đăng ký kinh doanh|đăng ký doanh nghiệp|\btax\s+(?:code|id|no|number|identification)|business registration|` +
		`số tài khoản|\bstk)[^\d]{0,20}$`)
	branchCodeRe = regexp.MustCompile(`^-\d{3}\b`)
	dateRe       = regexp.MustCompile(`^\d{1,2}[ .\-–]{1,3}\d{1,2}[ .\-–]{1,3}(?:19|20)\d{2}(?:\D|$)`)
	yearsRe      = regexp.MustCompile(`^\(?(?:19|20)\d{2}\D+(?:19|20)\d{2}\D*$`)
	groupedRe    = regexp.MustCompile(`^\d{1,3}(?:[.,]\d{3})+$`)
)

func findPhones(text string) []contactSpan {
	var spans []contactSpan
	for from := 0; ; {
		m := vnPhoneRe.FindStringIndex(text[from:])
		if m == nil {
			break
		}
		span := contactSpan{from + m[0], from + m[1]}
		if isPhoneAt(text, span) {
			from = span.end
			// "(028) 3812 3456" starts at the parenthesis.
			if span.start > 0 && text[span.start-1] == '(' && strings.Contains(text[span.start:span.end], ")") {
				span.start--
			}
			spans = append(spans, span)
		} else {
			// The refused run may hide the start of a real number, so go on from its next character.
			from = span.start + 1
		}
	}
	for _, m := range hotlineRe.FindAllStringSubmatchIndex(text, -1) {
		spans = append(spans, contactSpan{m[2], m[3]})
	}
	for _, m := range labelledPhoneRe.FindAllStringSubmatchIndex(text, -1) {
		if !isAmountOrYears(text[m[4]:m[5]]) {
			spans = append(spans, contactSpan{m[2], m[3]})
		}
	}
	return spans
}

// isPhoneAt checks what surrounds a run of digits shaped like a Vietnamese phone number, to leave out a part
// of a longer number, a date with a time, and a tax or account code.
func isPhoneAt(text string, span contactSpan) bool {
	before, number, after := text[:span.start], text[span.start:span.end], text[span.end:]
	if n := len(before); n > 0 && (isDigit(before[n-1]) || n > 1 && strings.IndexByte(".,-", before[n-1]) >= 0 && isDigit(before[n-2])) {
		return false
	}
	if after != "" && (isDigit(after[0]) || len(after) > 1 && (after[0] == '.' || after[0] == ',') && isDigit(after[1])) {
		return false
	}
	if branchCodeRe.MatchString(after) || dateRe.MatchString(number) {
		return false
	}
	if len(before) > 80 {
		before = before[len(before)-80:]
	}
	return !strings.HasPrefix(number, "0") || !codeLabelRe.MatchString(before)
}

func isDigit(b byte) bool { return b >= '0' && b <= '9' }

// isAmountOrYears reports whether a labelled number is a sum ("phone allowance: 10.000.000"), a count of users
// or a range of years rather than a phone number.
func isAmountOrYears(number string) bool {
	if yearsRe.MatchString(number) {
		return true
	}
	return !strings.HasPrefix(number, "0") && !strings.HasPrefix(number, "+") &&
		(strings.HasSuffix(number, "000") || groupedRe.MatchString(number))
}

const (
	chatApps      = `(?:zalo|telegram|skype|whatsapp|viber|wechat|messenger|kakaotalk|discord|line[ ]id)`
	chatQualifier = `(?:[ ](?:id|oa|group|channel|account|username|nick|nhóm|kênh|số|cá nhân))?`
)

var (
	// "Telegram @abc", "Skype: live:abc"; Facebook too, whose name alone says little in a marketing JD.
	chatHandleRe = regexp.MustCompile(`(?i)` + notInWord + `((?:` + chatApps + `|facebook|fb)` + chatQualifier +
		`[^\p{L}\p{N}\n@]{0,3}(?:@[a-z0-9_][a-z0-9_.]{2,}|live:[a-z0-9_.\-]{3,}))`)
	chatNumberRe = regexp.MustCompile(`(?i)` + notInWord + `((?:` + chatApps + `|facebook|fb)` + chatQualifier +
		`[^\p{L}\p{N}\n+(]{0,3}(` + labelledNumber + `))`)
	// chatNameRe takes what follows the colon, up to the end of the phrase; isAccountName judges it.
	chatNameRe = regexp.MustCompile(`(?i)` + notInWord + `(` + chatApps + chatQualifier + `[ ]?:[ ]?)([^\n,;|/()]{1,60})`)
)

func findChatAccounts(text string) []contactSpan {
	spans := make([]contactSpan, 0, 4)
	for _, m := range chatHandleRe.FindAllStringSubmatchIndex(text, -1) {
		spans = append(spans, contactSpan{m[2], m[3]})
	}
	for _, m := range chatNumberRe.FindAllStringSubmatchIndex(text, -1) {
		if !isAmountOrYears(text[m[4]:m[5]]) {
			spans = append(spans, contactSpan{m[2], m[3]})
		}
	}
	for _, m := range chatNameRe.FindAllStringSubmatchIndex(text, -1) {
		if length := accountNameLength(text[m[4]:m[5]]); length > 0 {
			spans = append(spans, contactSpan{m[2], m[4] + length})
		}
	}
	return spans
}

// Words after "Zalo:" that start a description of the work or a product name, not an account.
var chatWorkWords = wordSet(`api apis sdk oa zns bot bots chatbot webhook app mini ads marketing business official
	cloud pay login connect integration support messages message messaging customer customers content social group
	groups channel channels admin team có không yes no and và hoặc`)

// Words that introduce a person: "Zalo: chị Lan".
var personTitles = wordSet(`ms mr mrs miss chị anh cô chú em bạn`)

func wordSet(words string) map[string]bool {
	set := map[string]bool{}
	for _, word := range strings.Fields(words) {
		set[word] = true
	}
	return set
}

// maxAccountWords is how many words of an account name are read.
const maxAccountWords = 5

// accountNameLength returns how many bytes of phrase, the text after "Zalo:", are the name of an account, or 0
// when it reads as a description. An account is a handle (saomai_hr), or a name: every word capitalised (Sao
// Mai HR), while a description only capitalises its first word (Trả lời khách hàng).
func accountNameLength(phrase string) int {
	words := strings.Fields(phrase)
	if len(words) == 0 {
		return 0
	}
	first := strings.TrimRight(words[0], ".!?-–")
	if chatWorkWords[strings.ToLower(first)] {
		return 0
	}
	if isHandle(first, len(words) == 1) {
		return strings.Index(phrase, words[0]) + len(first)
	}
	name, end := 0, 0
	titled := personTitles[strings.ToLower(first)]
	for i, word := range words {
		r, _ := utf8.DecodeRuneInString(word)
		if i == maxAccountWords || !unicode.IsUpper(r) && (i > 0 || !titled) {
			break
		}
		name++
		end += strings.Index(phrase[end:], word) + len(word)
		if strings.HasSuffix(word, ".") && !personTitles[strings.ToLower(strings.TrimSuffix(word, "."))] {
			words = words[:i+1] // the sentence ends here
			break
		}
	}
	if name >= 2 || name == 1 && len(words) == 1 && !titled {
		return end
	}
	return 0
}

// isHandle reports whether word is an account handle: letters with a digit, an underscore or a dot inside. A
// plain lower-case word counts only when it is all there is ("Skype: saomaihr").
func isHandle(word string, alone bool) bool {
	letters, marks, plain := 0, 0, true
	for i, r := range word {
		switch {
		case r >= 'a' && r <= 'z':
			letters++
		case r >= 'A' && r <= 'Z':
			letters++
			plain = false
		case r >= '0' && r <= '9', r == '_', r == '.' && i > 0:
			marks++
			plain = false
		default:
			return false
		}
	}
	return letters >= 2 && letters+marks >= 5 && (marks > 0 || plain && alone)
}

func matchSpans(re *regexp.Regexp, text string) []contactSpan {
	matches := re.FindAllStringIndex(text, -1)
	spans := make([]contactSpan, 0, len(matches))
	for _, m := range matches {
		spans = append(spans, contactSpan{m[0], m[1]})
	}
	return spans
}
