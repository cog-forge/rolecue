package service

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
)

func TestCheckTargets(t *testing.T) {
	stored := []domain.RoleRequirement{{Name: "Go", Target: "ship small services"}}
	for _, tc := range []struct {
		target, want string
		ok           bool
	}{
		{"expert", "Expert", true},
		{"Unspecified", "Unspecified", true},
		{"ship small services", "ship small services", true},
		{"Godlike", "Godlike", false},
	} {
		next := []domain.RoleRequirement{{Name: "Golang", Target: tc.target}}
		err := checkTargets(next, stored)
		if (err == nil) != tc.ok || next[0].Target != tc.want {
			t.Errorf("%q: target %q, err %v", tc.target, next[0].Target, err)
		}
	}
}
