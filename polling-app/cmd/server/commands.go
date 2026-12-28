package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

const usage = `usage: server <command>

  serve                          run the web service (the default)
  open [-limit N] [NAME]         open a room and print its code
  ask TEXT OPTION OPTION [...]   add a question and send it to the phones
  close                          close the open question and print the result
  cancel                         withdraw the open question
  end                            close the room
  status                         show where the show stands

  admin NAME                     create an admin account; asks for the password
  passwd NAME                    give an account a new password; signs its devices out
  argon-bench                    time one password check with the current settings

  backup [-keep N] DIR           write a copy of the database into DIR, keep the newest N
  restore FILE                   put a copy back in place of the database. Stop the
                                 service first: it must not have the file open.
  healthcheck                    ask the running service whether it is well (for Docker)

Configuration, from the environment:

  POLLING_DB              path of the database file          (data/polling.db)
  POLLING_ADDR            address to listen on               (127.0.0.1:8080)
  POLLING_PUBLIC_URL      address the public types           (http://localhost:8080)
  POLLING_CLIENT_ADDRESS  header in which the intermediary writes the client's
                          address, such as CF-Connecting-IP. Set it only when
                          nothing else can reach the service.  (none)
  POLLING_CONTACT         line shown on the privacy page
  POLLING_ARGON2          cost of a password check           (m=65536,t=3,p=2)
  POLLING_ROOM_IDLE       a room nobody uses closes after    (6h)
  POLLING_LOG             info or debug                      (info)
`

// command is the shape shared by every command. A function is a value in Go: it can be
// stored in a map and called later, which makes the choice of a command a lookup.
type command func(ctx context.Context, cfg config, st *store.Store, args []string, out io.Writer) error

var commands = map[string]command{
	"serve":  serve,
	"open":   openRoom,
	"ask":    ask,
	"close":  closeQuestion,
	"cancel": cancelQuestion,
	"end":    endRoom,
	"status": status,

	"admin":       createAdmin,
	"passwd":      setPassword,
	"argon-bench": argonBench,
	"backup":      backup,
}

func openRoom(ctx context.Context, cfg config, st *store.Store, args []string, out io.Writer) error {
	// A flag set of its own, so that -limit belongs to "open" and to no other command.
	flags := flag.NewFlagSet("open", flag.ContinueOnError)
	limit := flags.Int("limit", vote.DefaultLimit, "how many phones may join")
	if err := flags.Parse(args); err != nil {
		return err
	}
	name := "Spectacle"
	if flags.NArg() > 0 {
		name = flags.Arg(0)
	}

	room, err := st.OpenRoom(ctx, name, *limit)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Room %q is open for %d phones.\n", room.Name, room.Limit)
	fmt.Fprintf(out, "Code: %s\n", room.Code)
	fmt.Fprintf(out, "Link: %s\n", cfg.joinLink(room.Code))
	return nil
}

func ask(ctx context.Context, _ config, st *store.Store, args []string, out io.Writer) error {
	if len(args) < 1 {
		return errors.New(`usage: server ask "Question ?" "Option 1" "Option 2" [...]`)
	}
	// The same check as every other way in: the rule lives in one place.
	content, err := vote.NewQuestion(args[0], args[1:])
	if err != nil {
		return err
	}
	q, err := st.AddQuestion(ctx, content)
	if err != nil {
		return err
	}
	if _, err := st.PushQuestion(ctx, q.ID); err != nil {
		return fmt.Errorf("the question is in the waiting list but was not sent: %w", err)
	}
	fmt.Fprintf(out, "On the phones: %s\n", q.Text)
	return nil
}

func closeQuestion(ctx context.Context, _ config, st *store.Store, _ []string, out io.Writer) error {
	open, err := st.OpenQuestion(ctx)
	if err != nil {
		return noQuestion(err)
	}
	q, err := st.CloseQuestion(ctx, open.ID)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Closed: %s\n", q.Text)
	printCounts(out, q.Options, q.Counts)
	fmt.Fprintln(out, describe(q))
	return nil
}

func cancelQuestion(ctx context.Context, _ config, st *store.Store, _ []string, out io.Writer) error {
	open, err := st.OpenQuestion(ctx)
	if err != nil {
		return noQuestion(err)
	}
	q, err := st.CancelQuestion(ctx, open.ID)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Cancelled: %s\n", q.Text)
	return nil
}

func endRoom(ctx context.Context, _ config, st *store.Store, _ []string, out io.Writer) error {
	room, err := st.CurrentRoom(ctx)
	if err != nil {
		return err
	}
	if err := st.CloseRoom(ctx, room.ID); err != nil {
		return err
	}
	fmt.Fprintf(out, "Room %q is closed. Who voted what is deleted; questions and results are kept.\n", room.Name)
	return nil
}

func status(ctx context.Context, cfg config, st *store.Store, _ []string, out io.Writer) error {
	room, err := st.CurrentRoom(ctx)
	if errors.Is(err, store.ErrNoRoom) {
		fmt.Fprintln(out, "No room is open.")
		return nil
	}
	if err != nil {
		return err
	}
	joined, err := st.Participants(ctx, room.ID)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Room %q, code %s, %d of %d phones joined.\n", room.Name, room.Code, joined, room.Limit)
	fmt.Fprintf(out, "Link: %s\n", cfg.joinLink(room.Code))

	q, err := st.OpenQuestion(ctx)
	if errors.Is(err, store.ErrNotFound) {
		fmt.Fprintln(out, "No question is on the phones.")
		return nil
	}
	if err != nil {
		return err
	}
	counts, err := st.Counts(ctx, q.ID)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "On the phones: %s\n", q.Text)
	printCounts(out, q.Options, counts)
	return nil
}

func noQuestion(err error) error {
	if errors.Is(err, store.ErrNotFound) {
		return errors.New("no question is on the phones")
	}
	return err
}

func printCounts(out io.Writer, options []string, counts []int) {
	for i, option := range options {
		fmt.Fprintf(out, "  %4d  %s\n", counts[i], option)
	}
}

// describe says the outcome of a closed question in words, with the wording of the spec.
func describe(q store.Question) string {
	switch q.Outcome.Kind {
	case vote.Winner:
		return "Choix : " + q.Options[q.Outcome.Leaders[0]]
	case vote.Tie:
		text := "Ex æquo :"
		for i, leader := range q.Outcome.Leaders {
			if i > 0 {
				text += " /"
			}
			text += " " + q.Options[leader]
		}
		return text
	default:
		return "Aucun vote"
	}
}
