package vote_test

import (
	"slices"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestDecide(t *testing.T) {
	tests := []struct {
		name        string
		counts      []int
		wantKind    vote.Kind
		wantLeaders []int
	}{
		{"a single vote decides", []int{0, 1}, vote.Winner, []int{1}},
		{"one vote of difference is enough", []int{51, 50}, vote.Winner, []int{0}},
		{"clear winner among four", []int{3, 40, 12, 7}, vote.Winner, []int{1}},
		{"exact tie between two", []int{20, 20}, vote.Tie, []int{0, 1}},
		{"tie at the top, a third option behind", []int{20, 5, 20}, vote.Tie, []int{0, 2}},
		{"every option tied", []int{7, 7, 7}, vote.Tie, []int{0, 1, 2}},
		{"a tie behind the winner does not count", []int{9, 4, 4}, vote.Winner, []int{0}},
		{"nobody voted", []int{0, 0, 0}, vote.NoVote, nil},
		{"no counts at all", nil, vote.NoVote, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := vote.Decide(tt.counts)
			if got.Kind != tt.wantKind {
				t.Errorf("kind = %q, want %q", got.Kind, tt.wantKind)
			}
			// slices.Equal treats a nil slice and an empty one as equal, which is what is
			// meant here: "no leaders", however it is stored.
			if !slices.Equal(got.Leaders, tt.wantLeaders) {
				t.Errorf("leaders = %v, want %v", got.Leaders, tt.wantLeaders)
			}
		})
	}
}
