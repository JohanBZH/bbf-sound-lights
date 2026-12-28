// The tests live in package vote_test, not vote: they can only use what is exported, exactly
// like the store and the HTTP layer will. A rule that cannot be tested from here cannot be used
// from there either.
package vote_test

import (
	"errors"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestNext(t *testing.T) {
	// The life cycle as the spec draws it. This list is written from the diagram, not copied
	// from the code, and the loop below checks every status against every action: the five
	// pairs listed must lead where the diagram says, the twenty-five others must be refused.
	type key struct {
		from   vote.Status
		action vote.Action
	}
	allowed := map[key]vote.Status{
		{vote.Proposed, vote.Accept}: vote.Waiting,
		{vote.Proposed, vote.Reject}: vote.Rejected,
		{vote.Waiting, vote.Push}:    vote.Open,
		{vote.Open, vote.Close}:      vote.Closed,
		{vote.Open, vote.Cancel}:     vote.Cancelled,
	}

	for _, from := range vote.Statuses {
		for _, action := range vote.Actions {
			// t.Run makes each pair its own test, with its own name in the report and its
			// own pass or fail. `go test -run 'TestNext/open_close'` runs just one.
			t.Run(string(from)+"_"+string(action), func(t *testing.T) {
				got, err := vote.Next(from, action)

				want, ok := allowed[key{from, action}]
				if ok {
					if err != nil {
						t.Fatalf("unexpected error: %v", err)
					}
					if got != want {
						t.Errorf("got %q, want %q", got, want)
					}
					return
				}

				if !errors.Is(err, vote.ErrNotAllowed) {
					t.Errorf("error = %v, want ErrNotAllowed", err)
				}
				if got != from {
					t.Errorf("a refused action changed the status to %q", got)
				}
			})
		}
	}
}

func TestCheckPush(t *testing.T) {
	tests := []struct {
		name        string
		roomOpen    bool
		anotherOpen bool
		want        error
	}{
		{"room open and nothing on the phones", true, false, nil},
		{"room closed", false, false, vote.ErrRoomClosed},
		{"another question is open", true, true, vote.ErrAnotherOpen},
		{"room closed wins over the other reason", false, true, vote.ErrRoomClosed},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := vote.CheckPush(tt.roomOpen, tt.anotherOpen); !errors.Is(got, tt.want) {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

// A question can be edited or deleted only while it waits, and asked again only once it is
// over. Every status is tried, so a status added later has to be placed in both tables.
func TestCheckEditAndAgain(t *testing.T) {
	editable := map[vote.Status]bool{vote.Waiting: true}
	repeatable := map[vote.Status]bool{vote.Closed: true, vote.Cancelled: true}

	for _, status := range vote.Statuses {
		t.Run(string(status), func(t *testing.T) {
			err := vote.CheckEdit(status)
			if editable[status] && err != nil {
				t.Errorf("CheckEdit: %v, want allowed", err)
			}
			if !editable[status] && !errors.Is(err, vote.ErrNotAllowed) {
				t.Errorf("CheckEdit: %v, want ErrNotAllowed", err)
			}

			err = vote.CheckAgain(status)
			if repeatable[status] && err != nil {
				t.Errorf("CheckAgain: %v, want allowed", err)
			}
			if !repeatable[status] && !errors.Is(err, vote.ErrNotAllowed) {
				t.Errorf("CheckAgain: %v, want ErrNotAllowed", err)
			}
		})
	}
}
