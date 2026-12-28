package vote_test

import (
	"errors"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestCheckLimit(t *testing.T) {
	tests := []struct {
		n    int
		want error
	}{
		{vote.MinLimit - 1, vote.ErrLimitRange},
		{vote.MinLimit, nil},
		{vote.DefaultLimit, nil},
		{vote.MaxLimit, nil},
		{vote.MaxLimit + 1, vote.ErrLimitRange},
		{0, vote.ErrLimitRange},
		{-5, vote.ErrLimitRange},
	}
	for _, tt := range tests {
		if got := vote.CheckLimit(tt.n); !errors.Is(got, tt.want) {
			t.Errorf("CheckLimit(%d) = %v, want %v", tt.n, got, tt.want)
		}
	}
}

func TestCheckJoin(t *testing.T) {
	tests := []struct {
		name         string
		alreadyIn    bool
		participants int
		limit        int
		want         error
	}{
		{"empty room", false, 0, 150, nil},
		{"last place", false, 149, 150, nil},
		{"full", false, 150, 150, vote.ErrRoomFull},
		{"full, but this phone joined before", true, 150, 150, nil},
		{"limit lowered under the present count, newcomer", false, 120, 100, vote.ErrRoomFull},
		{"limit lowered under the present count, phone already in", true, 120, 100, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := vote.CheckJoin(tt.alreadyIn, tt.participants, tt.limit)
			if !errors.Is(got, tt.want) {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCheckVote(t *testing.T) {
	tests := []struct {
		name    string
		status  vote.Status
		options int
		choice  int
		want    error
	}{
		{"first option", vote.Open, 3, 0, nil},
		{"last option", vote.Open, 3, 2, nil},
		{"one past the last option", vote.Open, 3, 3, vote.ErrNoOption},
		{"negative index", vote.Open, 3, -1, vote.ErrNoOption},
		{"late vote, question closed", vote.Closed, 3, 0, vote.ErrNotOpen},
		{"question cancelled", vote.Cancelled, 3, 0, vote.ErrNotOpen},
		{"question not pushed yet", vote.Waiting, 3, 0, vote.ErrNotOpen},
		{"closed wins over a bad index", vote.Closed, 3, 9, vote.ErrNotOpen},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := vote.CheckVote(tt.status, tt.options, tt.choice)
			if !errors.Is(got, tt.want) {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}
