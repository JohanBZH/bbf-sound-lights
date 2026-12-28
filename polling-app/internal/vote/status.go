// Package vote holds the rules of the secret vote: the life of a question, who may vote, who
// may join, and how a result is decided.
//
// Nothing here reads a clock, a network or a database. Every function takes plain values and
// returns plain values, so each rule can be tested in a few microseconds, and the packages that
// do I/O (store, httpapi) only have to ask "is this allowed?" before they write.
package vote

import (
	"errors"
	"fmt"
)

// Status is where a question stands in its life.
//
// It is a string and not a number on purpose: the value is written to the database and sent to
// the pages. "open" stays readable there, and reordering the constants below can never change
// the meaning of a stored row, which is what happens with numbered constants.
type Status string

const (
	Proposed  Status = "proposed"  // written by the MC, not yet seen by the admin
	Waiting   Status = "waiting"   // in the waiting list, still editable
	Open      Status = "open"      // on the phones, votes are accepted
	Closed    Status = "closed"    // counts frozen, outcome known
	Cancelled Status = "cancelled" // withdrawn while open, no outcome announced
	Rejected  Status = "rejected"  // a proposal the admin refused
)

// Statuses lists every status, for code that has to walk them all.
var Statuses = []Status{Proposed, Waiting, Open, Closed, Cancelled, Rejected}

// Action is something done to a question that moves it to another status.
type Action string

const (
	Accept Action = "accept" // the admin takes a proposal into the waiting list
	Reject Action = "reject" // the admin refuses a proposal
	Push   Action = "push"   // the admin sends a waiting question to the phones
	Close  Action = "close"  // the admin ends the vote, or the room closes under it
	Cancel Action = "cancel" // the admin withdraws an open question
)

// Actions lists every action.
var Actions = []Action{Accept, Reject, Push, Close, Cancel}

// transitions is the whole life cycle in one place: for each status, the actions it allows and
// where each one leads. A pair that is absent is forbidden. Closed, Cancelled and Rejected have
// no entry at all: they are final.
var transitions = map[Status]map[Action]Status{
	Proposed: {Accept: Waiting, Reject: Rejected},
	Waiting:  {Push: Open},
	Open:     {Close: Closed, Cancel: Cancelled},
}

// ErrNotAllowed is returned when an action does not apply to a question in its current status.
//
// It is a value, declared once. Callers do not compare error texts; they ask
// errors.Is(err, vote.ErrNotAllowed), which still answers true after the error has been wrapped
// with more detail, as Next does below.
var ErrNotAllowed = errors.New("action not allowed in this status")

// Next returns the status a question reaches when action a is applied to it in status from.
// When the action is not allowed, it returns from unchanged and an error wrapping ErrNotAllowed.
func Next(from Status, a Action) (Status, error) {
	// Reading a missing key from a map gives the zero value, and reading from a nil map is
	// legal. So for a final status transitions[from] is nil, the second lookup finds nothing,
	// and ok is false. No special case is needed.
	to, ok := transitions[from][a]
	if !ok {
		return from, fmt.Errorf("%w: cannot %s a question that is %s", ErrNotAllowed, a, from)
	}
	return to, nil
}

// CheckEdit says whether the text and options of a question may still be changed, or the
// question deleted: only while it waits. Once pushed, it is part of what the public saw.
func CheckEdit(s Status) error {
	if s != Waiting {
		return fmt.Errorf("%w: a question that is %s cannot be edited or deleted", ErrNotAllowed, s)
	}
	return nil
}

// CheckAgain says whether a question may be asked again. Asking again makes a copy in the
// waiting list, so the first result is never overwritten.
func CheckAgain(s Status) error {
	if s != Closed && s != Cancelled {
		return fmt.Errorf("%w: only a closed or cancelled question can be asked again", ErrNotAllowed)
	}
	return nil
}

// Errors that refuse a push for a reason outside the question itself.
var (
	ErrRoomClosed  = errors.New("the room is not open")
	ErrAnotherOpen = errors.New("another question is already open")
)

// CheckPush says whether a question may be pushed now. Next already says the question must be
// waiting; this adds the two conditions that depend on the rest of the room.
func CheckPush(roomOpen, anotherOpen bool) error {
	if !roomOpen {
		return ErrRoomClosed
	}
	if anotherOpen {
		return ErrAnotherOpen
	}
	return nil
}
