package vote

import (
	"errors"
	"strings"
	"unicode/utf8"
)

// Limits on the content of a question. The option count comes from the spec (WR4). The two
// lengths are a choice made here: a question must fit a phone held upright, and an option must
// fit one button.
const (
	MinOptions   = 2
	MaxOptions   = 6
	MaxTextLen   = 200 // characters
	MaxOptionLen = 60  // characters
)

// One error per reason, so a page can show its own sentence (in French for the MC) instead of
// showing the English text of the error.
var (
	ErrNoText          = errors.New("the question has no text")
	ErrTextTooLong     = errors.New("the question is too long")
	ErrOptionCount     = errors.New("a question needs 2 to 6 options")
	ErrEmptyOption     = errors.New("an option is empty")
	ErrOptionTooLong   = errors.New("an option is too long")
	ErrDuplicateOption = errors.New("two options are the same")
)

// Question is the content of a question once it has been checked. Build it with NewQuestion,
// so that code which receives a Question does not have to check it again. Go does not enforce
// this while the fields are exported; it is a convention of this project.
type Question struct {
	Text    string
	Options []string
}

// NewQuestion cleans and checks what a person typed. Spaces at both ends go, and runs of
// spaces or line breaks inside become one space. The options are copied: the Question returned
// never shares memory with the slice the caller passed in, so changing one later cannot
// silently change the other.
func NewQuestion(text string, options []string) (Question, error) {
	text = tidy(text)
	if text == "" {
		return Question{}, ErrNoText
	}
	if length(text) > MaxTextLen {
		return Question{}, ErrTextTooLong
	}
	if len(options) < MinOptions || len(options) > MaxOptions {
		return Question{}, ErrOptionCount
	}

	clean := make([]string, 0, len(options))
	for _, o := range options {
		o = tidy(o)
		if o == "" {
			return Question{}, ErrEmptyOption
		}
		if length(o) > MaxOptionLen {
			return Question{}, ErrOptionTooLong
		}
		for _, seen := range clean {
			// EqualFold ignores case: "Oui" and "oui" would be the same button twice.
			if strings.EqualFold(seen, o) {
				return Question{}, ErrDuplicateOption
			}
		}
		clean = append(clean, o)
	}
	return Question{Text: text, Options: clean}, nil
}

// tidy trims s and collapses every run of white space into one space.
func tidy(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// length counts characters. len(s) would count bytes, and in UTF-8 "é" takes two: a French
// sentence would hit the limit earlier than an English one of the same length.
func length(s string) int {
	return utf8.RuneCountInString(s)
}
