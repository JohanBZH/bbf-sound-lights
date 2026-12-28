package vote

import "errors"

// Limits on a programme. They are choices made here: a programme is prepared by one person
// for one evening, and these bounds keep a request, and the list of programmes, small.
const (
	MaxNameLen            = 80 // characters, for a programme and for a room
	MaxProgrammeQuestions = 30
)

var (
	ErrNoName           = errors.New("the programme has no name")
	ErrNameTooLong      = errors.New("the name is too long")
	ErrTooManyQuestions = errors.New("a programme holds at most 30 questions")
)

// Programme is a prepared evening: the name and audience limit the room will take, and the
// questions that will be put on the waiting list, in order. It is a template: opening a room
// with it copies the questions, and what happens to the copies never changes the programme.
//
// Build it with NewProgramme, as a Question with NewQuestion.
type Programme struct {
	Name      string
	Limit     int
	Questions []Question
}

// NewProgramme checks a programme. The questions must have been built by NewQuestion; a
// programme with no question yet is allowed, since it is saved while it is being written.
func NewProgramme(name string, limit int, questions []Question) (Programme, error) {
	name = tidy(name)
	if name == "" {
		return Programme{}, ErrNoName
	}
	if length(name) > MaxNameLen {
		return Programme{}, ErrNameTooLong
	}
	if err := CheckLimit(limit); err != nil {
		return Programme{}, err
	}
	if len(questions) > MaxProgrammeQuestions {
		return Programme{}, ErrTooManyQuestions
	}
	// A copy, for the reason given at NewQuestion: the caller's slice stays the caller's.
	return Programme{Name: name, Limit: limit, Questions: append([]Question{}, questions...)}, nil
}
