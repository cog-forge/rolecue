package textsafe

import (
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestFindContactDetailsFinds(t *testing.T) {
	tests := map[string]struct {
		in   string
		want []string
	}{
		// E-mail addresses, also disguised.
		"e-mail":                    {"Gửi CV về hr@saomai.vn trước ngày 30/09.", []string{"hr@saomai.vn"}},
		"e-mail, two-part ending":   {"Email: tuyen.dung+go@mail.saomai.com.vn.", []string{"tuyen.dung+go@mail.saomai.com.vn"}},
		"full-width at sign":        {"hr＠saomai.vn", []string{"hr@saomai.vn"}},
		"zero-width characters":     {"hr\u200b@sao\u200bmai.vn", []string{"hr@saomai.vn"}},
		"(at) and dot":              {"Contact hr (at) company dot com for details", []string{"hr (at) company dot com"}},
		"[at] and [dot]":            {"hr[at]saomai[dot]vn", []string{"hr[at]saomai[dot]vn"}},
		"[a]":                       {"Mail: hr [a] saomai.vn", []string{"hr [a] saomai.vn"}},
		"(a cong) and cham":         {"hr (a cong) abc cham com", []string{"hr (a cong) abc cham com"}},
		"a còng and chấm":           {"liên hệ tuyendung a còng saomai chấm com chấm vn nhé", []string{"tuyendung a còng saomai chấm com chấm vn"}},
		"(a còng)":                  {"hr (a còng) saomai.com.vn", []string{"hr (a còng) saomai.com.vn"}},
		"spaces around the at sign": {"hr @ saomai.vn", []string{"hr @ saomai.vn"}},
		"at and dot spelled out":    {"write to jobs at saomai dot com today", []string{"jobs at saomai dot com"}},

		// Links.
		"https link":          {"Apply: https://saomai.vn/careers?id=1.", []string{"https://saomai.vn/careers?id=1"}},
		"link in parentheses": {"(xem http://saomai.vn/jd)", []string{"http://saomai.vn/jd"}},
		"www":                 {"Visit www.saomai.com.vn, please", []string{"www.saomai.com.vn"}},
		"form":                {"Điền form forms.gle/abc123 để ứng tuyển", []string{"forms.gle/abc123"}},
		"shortener":           {"CV: bit.ly/x", []string{"bit.ly/x"}},
		"other shortener":     {"linktr.ee/saomaihr", []string{"linktr.ee/saomaihr"}},
		"host with a path":    {"Chi tiết tại saomai.example/tuyen-dung;", []string{"saomai.example/tuyen-dung"}},
		"zalo link":           {"zalo.me/0912345678", []string{"zalo.me/0912345678"}},
		"telegram link":       {"t.me/saomai_hr", []string{"t.me/saomai_hr"}},

		// Phone numbers.
		"mobile":                {"SĐT 0912345678", []string{"SĐT 0912345678"}},
		"mobile, spaces":        {"gọi 0912 345 678 gặp Lan", []string{"0912 345 678"}},
		"mobile, dots":          {"0912.345.678", []string{"0912.345.678"}},
		"mobile, dashes":        {"0912 - 345 - 678", []string{"0912 - 345 - 678"}},
		"mobile, no-break":      {"0912\u00a0345\u00a0678", []string{"0912 345 678"}},
		"mobile, glued":         {"LH0912345678", []string{"0912345678"}},
		"+84":                   {"+84 912 345 678", []string{"+84 912 345 678"}},
		"(+84)":                 {"(+84) 912-345-678", []string{"(+84) 912-345-678"}},
		"+84 (0)":               {"+84 (0) 912 345 678", []string{"+84 (0) 912 345 678"}},
		"84 without plus":       {"84912345678", []string{"84912345678"}},
		"landline":              {"(028) 3812 3456", []string{"(028) 3812 3456"}},
		"landline in brackets":  {"(xem 028 3812 3456)", []string{"028 3812 3456"}},
		"landline, +84":         {"+84 28 3812 3456", []string{"+84 28 3812 3456"}},
		"landline, short label": {"Fax: 024.3825.4512", []string{"Fax: 024.3825.4512"}},
		"two numbers":           {"0912 345 678 - 0987 654 321", []string{"0912 345 678", "0987 654 321"}},
		"two numbers, joined":   {"0912345678/0987654321", []string{"0912345678", "0987654321"}},
		"after a date":          {"Hạn 30.05.2026 0912 345 678", []string{"0912 345 678"}},
		"after a tax code":      {"MST: 0312345678, ĐT: 0912345678", []string{"ĐT: 0912345678"}},
		"hotline":               {"Hotline: 1900 1234", []string{"Hotline: 1900 1234"}},
		"hotline, masked":       {"Hotline: 1900 xxxx", []string{"Hotline: 1900 xxxx"}},
		"hotline, 1800":         {"Tổng đài hỗ trợ 1800.6035", []string{"Tổng đài hỗ trợ 1800.6035"}},
		"foreign number":        {"Tel: +65 6123 4567", []string{"Tel: +65 6123 4567"}},

		// Chat accounts.
		"zalo name":               {"Zalo: Sao Mai HR", []string{"Zalo: Sao Mai HR"}},
		"zalo name in a sentence": {"Liên hệ Zalo: Sao Mai HR để được tư vấn", []string{"Zalo: Sao Mai HR"}},
		"zalo person":             {"Zalo: chị Lan (phòng nhân sự)", []string{"Zalo: chị Lan"}},
		"zalo one name":           {"Zalo: Lan.", []string{"Zalo: Lan"}},
		"zalo account":            {"Zalo OA: Sao Mai Tech", []string{"Zalo OA: Sao Mai Tech"}},
		"zalo number":             {"Zalo: 0912 345 678", []string{"Zalo: 0912 345 678"}},
		"telegram handle":         {"Telegram @abc", []string{"Telegram @abc"}},
		"telegram handle, colon":  {"telegram: @saomai_hr.", []string{"telegram: @saomai_hr"}},
		"skype live":              {"Skype: live:abc", []string{"Skype: live:abc"}},
		"skype plain":             {"Skype: saomaihr", []string{"Skype: saomaihr"}},
		"viber handle":            {"Viber: saomai_hr, 24/7", []string{"Viber: saomai_hr"}},
		"whatsapp number":         {"WhatsApp +84 912 345 678", []string{"WhatsApp +84 912 345 678"}},
		"whatsapp foreign":        {"WhatsApp: +1 650 555 0100", []string{"WhatsApp: +1 650 555 0100"}},
		"facebook handle":         {"Facebook: @saomaihr", []string{"Facebook: @saomaihr"}},

		"several, in order": {
			"Zalo: Sao Mai HR\nEmail hr@saomai.vn\nHotline: 1900 1234\nhttps://saomai.vn",
			[]string{"Zalo: Sao Mai HR", "hr@saomai.vn", "Hotline: 1900 1234", "https://saomai.vn"},
		},
		"the same one twice": {"hr@saomai.vn or HR@saomai.vn, 0912345678 or 0912 345 678", []string{"hr@saomai.vn", "0912345678"}},
	}
	for name, tc := range tests {
		t.Run(name, func(t *testing.T) {
			if got := FindContactDetails(tc.in, 5); !slices.Equal(got, tc.want) {
				t.Fatalf("FindContactDetails(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestFindContactDetailsLeavesTheWorkAlone(t *testing.T) {
	for _, text := range []string{
		"",
		// Salaries and other amounts.
		"Lương 8.000.000 - 9.000.000 VND", "8000000-9000000", "500.000.000", "$1,000 - $2,000", "1000-2000 USD",
		"Thưởng 0 - 300.000.000 VND", "Mức lương: 15.000.000đ - 20.000.000đ/tháng", "8,000,000 – 9,000,000 VND",
		"Doanh thu 84.500.000 - 90.000.000", "Phụ cấp điện thoại: 10.000.000 đồng/năm", "Zalo: 75.000.000 người dùng",
		// Tax, company and bank account codes.
		"MST 0312345678", "MST0312345678", "Mã số thuế: 0312345678-001", "Mã số thuế: 0312345678", "0312345678-001",
		"Mã số doanh nghiệp số 0312345678 do Sở KH&ĐT cấp", "Tax code: 0312345678", "Tax ID 0312345678",
		// Dates, years and hours.
		"Hạn nộp 30/09/2026", "09-10-2026 08:30", "05.08.2026 17 giờ", "15.05.2026 - 30.06.2026", "2019 - 2024",
		"Giờ làm việc 08:00 - 17:30", "08.00 - 12.00 13.30 - 17.30", "Samsung Phone (2019 - 2021)",
		// Versions, codes and addresses on a network.
		"Go 1.22.3, PostgreSQL 16.4", "react@18.2.0", "@angular/core", "192.168.100.100", "ISO 27001:2022", "24/7",
		// Technology names.
		"Node.js", "ASP.NET", "ASP.NET/MVC", "Vue.js", "socket.io", "Socket.IO/WebRTC", "Next.js/React", "CI/CD", "TCP/IP",
		"HTTP/HTTPS", "Akka.NET/Orleans", ".NET/C#", "Kỹ năng: (a) ASP.NET (b) Node.js (c) socket.io", "Dùng Monday.com/Jira",
		"Thành thạo kỹ năng.Java/Kotlin",
		// The work itself.
		"Trả lời email và điện thoại của khách", "Integrate the Zalo API", "Zalo OA", "Quản lý Zalo OA, Facebook",
		"Tích hợp Telegram bot", "Zalo: trả lời tin nhắn khách hàng", "Zalo: Chăm sóc khách hàng qua OA", "Zalo: API, Mini App",
		"Telegram: Bot API", "Kênh Zalo: chatbot", "Facebook: Meta Business Suite", "Telegram, Zalo, Viber",
		"Gọi 50 - 100 cuộc mỗi ngày", "Answer calls and e-mail at the front desk", "Look at the dot product",
		// The place of work.
		"123 Nguyễn Văn Linh, Quận 7", "Tầng 12, tòa nhà Sao Mai, 45 Lê Lợi, Quận 1, TP.HCM 700000",
	} {
		if got := FindContactDetails(text, 5); len(got) != 0 {
			t.Errorf("FindContactDetails(%q) = %q, want nothing", text, got)
		}
	}
}

func TestFindContactDetailsBoundsTheExcerpts(t *testing.T) {
	text := "a1@x.vn b2@x.vn c3@x.vn d4@x.vn e5@x.vn f6@x.vn"
	if got := FindContactDetails(text, 5); len(got) != 5 || got[4] != "e5@x.vn" {
		t.Fatalf("got %q, want the first five", got)
	}
	if got := FindContactDetails(text, 0); got != nil {
		t.Fatalf("got %q for a maximum of 0", got)
	}
	got := FindContactDetails("https://saomai.vn/"+strings.Repeat("ế", 300), 5)
	if len(got) != 1 || utf8.RuneCountInString(got[0]) != maxContactExcerpt || !utf8.ValidString(got[0]) {
		t.Fatalf("got %q, want one excerpt of %d characters", got, maxContactExcerpt)
	}
}

// A JD holds up to 20,000 characters and the check runs inside a save. The texts repeat what each rule
// starts to match and then refuses, so a rule that is not linear shows here.
func TestFindContactDetailsStaysFastOnALongText(t *testing.T) {
	for _, unit := range []string{
		"Xây dựng dịch vụ Go trên PostgreSQL. ", "a", "0", "09", "09 ", "05.08.2026 17 ", "MST 0312345678 ", "Zalo: ", "Zalo ",
		"a.", "a@", "a@a.", "(a) ", "0912345678-001 ", "hotline ", "1900 ", "www.", "hr at a dot ",
	} {
		text := strings.Repeat(unit, 20_000/utf8.RuneCountInString(unit))
		start := time.Now()
		FindContactDetails(text, 5)
		if took := time.Since(start); took > 2*time.Second {
			t.Errorf("%q repeated to 20,000 characters took %s", unit, took)
		}
	}
}

func BenchmarkFindContactDetails(b *testing.B) {
	text := strings.Repeat("Xây dựng dịch vụ Go trên PostgreSQL, lương 20.000.000 - 30.000.000 VND. ", 20_000/72)
	for b.Loop() {
		FindContactDetails(text, 5)
	}
}
