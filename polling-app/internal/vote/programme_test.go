package vote

import (
	"errors"
	"strings"
	"testing"
)

func TestNewProgramme(t *testing.T) {
	q, err := NewQuestion("Qui ?", []string{"A", "B"})
	if err != nil {
		t.Fatal(err)
	}
	many := make([]Question, MaxProgrammeQuestions+1)
	for i := range many {
		many[i] = q
	}

	tests := []struct {
		name      string
		title     string
		limit     int
		questions []Question
		want      error
	}{
		{"an ordinary programme", "Banquet du roi", 150, []Question{q, q}, nil},
		{"no question yet", "Banquet", 150, nil, nil},
		{"the most questions allowed", "Banquet", 150, many[:MaxProgrammeQuestions], nil},
		{"a name of 80 characters", strings.Repeat("é", MaxNameLen), 150, nil, nil},
		{"no name", "   ", 150, nil, ErrNoName},
		{"a name too long", strings.Repeat("é", MaxNameLen+1), 150, nil, ErrNameTooLong},
		{"a limit too low", "Banquet", MinLimit - 1, nil, ErrLimitRange},
		{"a limit too high", "Banquet", MaxLimit + 1, nil, ErrLimitRange},
		{"one question too many", "Banquet", 150, many, ErrTooManyQuestions},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NewProgramme(tt.title, tt.limit, tt.questions)
			if !errors.Is(err, tt.want) {
				t.Fatalf("error = %v, want %v", err, tt.want)
			}
			if err == nil && (got.Limit != tt.limit || len(got.Questions) != len(tt.questions)) {
				t.Errorf("got %+v", got)
			}
		})
	}

	// The name is tidied, and the list is a copy.
	list := []Question{q}
	p, _ := NewProgramme("  Banquet   du  roi ", 150, list)
	if p.Name != "Banquet du roi" {
		t.Errorf("name = %q", p.Name)
	}
	list[0] = Question{Text: "changed"}
	if p.Questions[0].Text != "Qui ?" {
		t.Error("the programme shares its list with the caller")
	}
}
