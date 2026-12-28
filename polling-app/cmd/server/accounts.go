package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"golang.org/x/term"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// askPassword obtains a new password from whoever runs the command. It is a variable so that
// the tests can replace it; the real one reads the terminal.
var askPassword = func(out io.Writer) (string, error) {
	fd := int(os.Stdin.Fd())
	if !term.IsTerminal(fd) {
		// Not a terminal: the password is piped in, one line. This is what a script uses.
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && line == "" {
			return "", errors.New("no password given on the standard input")
		}
		return strings.TrimRight(line, "\r\n"), nil
	}

	// On a terminal the password is asked twice and not shown while typed. It is never an
	// argument of the command: arguments are visible to every user of the machine in the
	// list of processes, and end up in the shell's history.
	fmt.Fprint(out, "Password (12 characters or more): ")
	first, err := term.ReadPassword(fd)
	fmt.Fprintln(out)
	if err != nil {
		return "", err
	}
	fmt.Fprint(out, "Again: ")
	second, err := term.ReadPassword(fd)
	fmt.Fprintln(out)
	if err != nil {
		return "", err
	}
	if string(first) != string(second) {
		return "", errors.New("the two passwords differ")
	}
	return string(first), nil
}

// newRecord asks for a password, checks it against the rule and returns its hash record.
func newRecord(ctx context.Context, cfg config, out io.Writer) (string, error) {
	password, err := askPassword(out)
	if err != nil {
		return "", err
	}
	if err := auth.CheckPassword(password); err != nil {
		return "", err
	}
	hasher, err := auth.NewHasher(cfg.argon, 1)
	if err != nil {
		return "", err
	}
	return hasher.Hash(ctx, password)
}

func accountName(args []string, command string) (string, error) {
	if len(args) != 1 || strings.TrimSpace(args[0]) == "" {
		return "", fmt.Errorf("usage: server %s NAME", command)
	}
	return strings.Join(strings.Fields(args[0]), " "), nil
}

// createAdmin makes an admin account. It is the only way to make one: the web interface can
// create the MC's account, never an admin, so that taking over the admin's browser session is
// not enough to plant a second admin that would survive a password change.
func createAdmin(ctx context.Context, cfg config, st *store.Store, args []string, out io.Writer) error {
	name, err := accountName(args, "admin")
	if err != nil {
		return err
	}
	if _, err := st.UserByName(ctx, name); err == nil {
		return fmt.Errorf("%w: %q (to change its password: server passwd %q)", store.ErrUserExists, name, name)
	} else if !errors.Is(err, store.ErrNoUser) {
		return err
	}
	record, err := newRecord(ctx, cfg, out)
	if err != nil {
		return err
	}
	user, err := st.CreateUser(ctx, name, auth.Admin, record)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Admin account %q created.\n", user.Name)
	return nil
}

func setPassword(ctx context.Context, cfg config, st *store.Store, args []string, out io.Writer) error {
	name, err := accountName(args, "passwd")
	if err != nil {
		return err
	}
	user, err := st.UserByName(ctx, name)
	if err != nil {
		return fmt.Errorf("%w: %q", err, name)
	}
	record, err := newRecord(ctx, cfg, out)
	if err != nil {
		return err
	}
	if err := st.SetPassword(ctx, user.ID, record); err != nil {
		return err
	}
	fmt.Fprintf(out, "Password of %q (%s) changed. Its devices are signed out.\n", user.Name, user.Role)
	return nil
}

// argonBench times a password check on this machine with the configured settings. The target
// of the spec is 0.2 to 0.5 second: slow enough to make guessing expensive, fast enough that
// signing in does not feel broken.
func argonBench(ctx context.Context, cfg config, _ *store.Store, _ []string, out io.Writer) error {
	hasher, err := auth.NewHasher(cfg.argon, 1)
	if err != nil {
		return err
	}
	record, err := hasher.Hash(ctx, "a password to measure with")
	if err != nil {
		return err
	}
	const runs = 5
	fastest := time.Duration(0)
	for range runs {
		start := time.Now()
		if _, err := hasher.Verify(ctx, record, "a password to measure with"); err != nil {
			return err
		}
		// The fastest run is the one least disturbed by whatever else the machine was
		// doing, so it is the best estimate of the cost itself.
		if took := time.Since(start); fastest == 0 || took < fastest {
			fastest = took
		}
	}
	fmt.Fprintf(out, "POLLING_ARGON2=%s: one check takes %d ms on this machine (fastest of %d).\n",
		cfg.argon, fastest.Milliseconds(), runs)
	switch {
	case fastest < 200*time.Millisecond:
		fmt.Fprintln(out, "Under the 200 to 500 ms target: raise t, or m if the machine has memory to spare.")
	case fastest > 500*time.Millisecond:
		fmt.Fprintln(out, "Over the 200 to 500 ms target: lower t first, then m (never under m=19456,t=2).")
	default:
		fmt.Fprintln(out, "Within the 200 to 500 ms target.")
	}
	return nil
}
