package repository

import (
	"testing"

	"github.com/google/uuid"
)

func TestTopicChangedBetweenUsesTheKeyOfTheSessionType(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	same := a
	tests := []struct {
		name string
		rows []ListTopicKeysRow
		want bool
	}{
		{"practice, same roadmap item", []ListTopicKeysRow{
			{Position: 2, Practice: true, RoadmapItemID: &a}, {Position: 3, Practice: true, RoadmapItemID: &same}}, false},
		{"practice, different roadmap item", []ListTopicKeysRow{
			{Position: 2, Practice: true, RoadmapItemID: &a}, {Position: 3, Practice: true, RoadmapItemID: &b}}, true},
		{"practice ignores the bank topic", []ListTopicKeysRow{
			{Position: 2, Practice: true, RoadmapItemID: &a, BankTopicID: &a}, {Position: 3, Practice: true, RoadmapItemID: &a, BankTopicID: &b}}, false},
		{"recruitment, same bank topic", []ListTopicKeysRow{
			{Position: 2, BankTopicID: &a}, {Position: 3, BankTopicID: &same}}, false},
		{"recruitment, different bank topic", []ListTopicKeysRow{
			{Position: 2, BankTopicID: &a}, {Position: 3, BankTopicID: &b}}, true},
		{"recruitment ignores the roadmap item", []ListTopicKeysRow{
			{Position: 2, RoadmapItemID: &a, BankTopicID: &a}, {Position: 3, RoadmapItemID: &b, BankTopicID: &a}}, false},
		{"unknown next", []ListTopicKeysRow{
			{Position: 2, BankTopicID: &a}, {Position: 3}}, true},
		{"unknown previous", []ListTopicKeysRow{
			{Position: 2}, {Position: 3, BankTopicID: &a}}, true},
		{"both unknown", []ListTopicKeysRow{{Position: 2}, {Position: 3}}, true},
		{"missing rows are unknown", nil, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := topicChangedBetween(tc.rows, 3); got != tc.want {
				t.Fatalf("topicChangedBetween = %v, want %v", got, tc.want)
			}
		})
	}
}
