package vote_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestNewQuestionRefuses(t *testing.T) {
	two := []string{"Oui", "Non"}
	tests := []struct {
		name    string
		text    string
		options []string
		want    error
	}{
		{"empty text", "", two, vote.ErrNoText},
		{"text of spaces only", " \n\t ", two, vote.ErrNoText},
		{"text one character too long", strings.Repeat("é", vote.MaxTextLen+1), two, vote.ErrTextTooLong},
		{"no options", "Qui ?", nil, vote.ErrOptionCount},
		{"one option", "Qui ?", []string{"Oui"}, vote.ErrOptionCount},
		{"seven options", "Qui ?", []string{"1", "2", "3", "4", "5", "6", "7"}, vote.ErrOptionCount},
		{"empty option", "Qui ?", []string{"Oui", "  "}, vote.ErrEmptyOption},
		{"option one character too long", "Qui ?", []string{"Oui", strings.Repeat("é", vote.MaxOptionLen+1)}, vote.ErrOptionTooLong},
		{"same option twice", "Qui ?", []string{"Oui", "Oui"}, vote.ErrDuplicateOption},
		{"same option, other case and spacing", "Qui ?", []string{"Le  Roi", "le roi "}, vote.ErrDuplicateOption},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := vote.NewQuestion(tt.text, tt.options)
			if !errors.Is(err, tt.want) {
				t.Errorf("error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestNewQuestionAccepts(t *testing.T) {
	tests := []struct {
		name        string
		text        string
		options     []string
		wantText    string
		wantOptions []string
	}{
		{
			name:        "two options",
			text:        "Le roi doit-il partir ?",
			options:     []string{"Oui", "Non"},
			wantText:    "Le roi doit-il partir ?",
			wantOptions: []string{"Oui", "Non"},
		},
		{
			name:        "six options",
			text:        "Qui ?",
			options:     []string{"1", "2", "3", "4", "5", "6"},
			wantText:    "Qui ?",
			wantOptions: []string{"1", "2", "3", "4", "5", "6"},
		},
		{
			name:        "spaces and line breaks are tidied",
			text:        "  Le roi\n doit-il   partir ? ",
			options:     []string{" Oui ", "Non\t"},
			wantText:    "Le roi doit-il partir ?",
			wantOptions: []string{"Oui", "Non"},
		},
		{
			// 200 accented letters are 400 bytes: this case fails if the limit counts bytes.
			name:        "the limits count characters, not bytes",
			text:        strings.Repeat("é", vote.MaxTextLen),
			options:     []string{strings.Repeat("à", vote.MaxOptionLen), "Non"},
			wantText:    strings.Repeat("é", vote.MaxTextLen),
			wantOptions: []string{strings.Repeat("à", vote.MaxOptionLen), "Non"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			q, err := vote.NewQuestion(tt.text, tt.options)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if q.Text != tt.wantText {
				t.Errorf("text = %q, want %q", q.Text, tt.wantText)
			}
			if !slices.Equal(q.Options, tt.wantOptions) {
				t.Errorf("options = %q, want %q", q.Options, tt.wantOptions)
			}
		})
	}
}

// A slice is a view on an array. If NewQuestion kept the caller's slice, writing to one would
// change the other. This test writes to the input afterwards and expects the question intact.
func TestNewQuestionCopiesItsOptions(t *testing.T) {
	in := []string{"Oui", "Non"}
	q, err := vote.NewQuestion("Qui ?", in)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	in[0] = "changed"
	if q.Options[0] != "Oui" {
		t.Errorf("the question shares its options with the caller: got %q", q.Options[0])
	}
}
