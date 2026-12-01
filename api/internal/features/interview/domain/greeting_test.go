package domain

import (
	"strings"
	"testing"
)

func TestGreetingText(t *testing.T) {
	cases := []struct {
		name  string
		kind  Type
		count int32
		ctx   GreetingContext
		want  string
	}{
		{
			name: "practice", kind: TypePractice, count: 10,
			ctx:  GreetingContext{InterviewerName: "Minh", RoleTitle: "Backend Developer"},
			want: "Hi, I'm Minh, and I'll be your interviewer today. This is a practice interview for the Backend Developer role, with 10 questions. Take your time and answer as you would in a real interview. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "recruitment", kind: TypeRecruitment, count: 8,
			ctx:  GreetingContext{InterviewerName: "Minh", RoleTitle: "Backend Developer", CompanyName: "Acme"},
			want: "Hi, I'm Minh, and I'll be interviewing you today for the Backend Developer position at Acme. We'll go through 8 questions. Take your time with each answer. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "practice without a name or a title", kind: TypePractice, count: 5,
			want: "Hi, I'll be your interviewer today. This is a practice interview, with 5 questions. Take your time and answer as you would in a real interview. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "recruitment without a name or a company", kind: TypeRecruitment, count: 3,
			ctx:  GreetingContext{RoleTitle: "Data Analyst"},
			want: "Hi, I'll be interviewing you today for the Data Analyst position. We'll go through 3 questions. Take your time with each answer. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "recruitment without a title keeps the company", kind: TypeRecruitment, count: 3,
			ctx:  GreetingContext{InterviewerName: "Lan", CompanyName: "Acme"},
			want: "Hi, I'm Lan, and I'll be interviewing you today at Acme. We'll go through 3 questions. Take your time with each answer. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "descriptors after a middle dot are not spoken", kind: TypeRecruitment, count: 10,
			ctx:  GreetingContext{InterviewerName: "Đức · Technical interviewer", RoleTitle: "DevOps Engineer · Cloud Platform", CompanyName: "Acme · Vietnam"},
			want: "Hi, I'm Đức, and I'll be interviewing you today for the DevOps Engineer position at Acme · Vietnam. We'll go through 10 questions. Take your time with each answer. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "a name that is only a descriptor is left out", kind: TypePractice, count: 2,
			ctx:  GreetingContext{InterviewerName: " · Mentor"},
			want: "Hi, I'll be your interviewer today. This is a practice interview, with 2 questions. Take your time and answer as you would in a real interview. Whenever you're ready, let me know and we'll begin.",
		},
		{
			name: "one question and untidy whitespace", kind: TypePractice, count: 1,
			ctx:  GreetingContext{InterviewerName: "  Minh \n", RoleTitle: " Backend\t  Developer "},
			want: "Hi, I'm Minh, and I'll be your interviewer today. This is a practice interview for the Backend Developer role, with one question. Take your time and answer as you would in a real interview. Whenever you're ready, let me know and we'll begin.",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := GreetingText(tc.kind, tc.count, tc.ctx); got != tc.want {
				t.Fatalf("GreetingText =\n%q\nwant\n%q", got, tc.want)
			}
		})
	}
}

func TestGreetingTextBoundsLongFields(t *testing.T) {
	long := strings.Repeat("x", 200)
	got := GreetingText(TypePractice, 2, GreetingContext{InterviewerName: long, RoleTitle: long})
	if strings.Contains(got, strings.Repeat("x", greetingFieldMax+1)) {
		t.Fatalf("a field was not bounded to %d runes: %q", greetingFieldMax, got)
	}
}
