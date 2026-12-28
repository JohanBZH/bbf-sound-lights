package vote

import "errors"

// The audience limit of a room (WR16). MaxLimit is not a taste: it is the figure the load test
// covers. Raising it means running that test again at the new figure.
const (
	MinLimit     = 10
	DefaultLimit = 150
	MaxLimit     = 300
)

var (
	ErrLimitRange = errors.New("the audience limit must be between 10 and 300")
	ErrRoomFull   = errors.New("the room is full")
	ErrNotOpen    = errors.New("the question is not open")
	ErrNoOption   = errors.New("no such option")
)

// CheckLimit says whether n is an acceptable audience limit.
func CheckLimit(n int) error {
	if n < MinLimit || n > MaxLimit {
		return ErrLimitRange
	}
	return nil
}

// CheckJoin says whether a phone may enter a room that already holds participants phones.
//
// A phone that joined before always gets back in, even when the room is full or the limit was
// lowered below the present count: lowering the limit stops newcomers, it throws nobody out.
//
// The answer is only as true as the count it is given. The store reads the count and adds the
// newcomer inside one transaction; otherwise two phones arriving together could both be told
// "one place left".
func CheckJoin(alreadyIn bool, participants, limit int) error {
	if alreadyIn {
		return nil
	}
	if participants >= limit {
		return ErrRoomFull
	}
	return nil
}

// CheckVote says whether a vote for the option at index choice can be recorded on a question
// in status s that has options options. Indexes start at 0.
func CheckVote(s Status, options, choice int) error {
	if s != Open {
		return ErrNotOpen
	}
	if choice < 0 || choice >= options {
		return ErrNoOption
	}
	return nil
}
