// Package auth holds what the service needs to know who is asking: password hashing, the
// roles, and the tokens of signed-in sessions. Like package vote it does no input or output;
// the store keeps the accounts and the HTTP layer reads the cookies.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

// The password rule: length is the only thing asked. Composition rules ("one digit, one
// capital") push people towards "Password1!" and add little.
const (
	MinPasswordLength = 12   // characters
	maxPasswordBytes  = 1024 // nobody types this; it only stops a megabyte being hashed
)

var (
	ErrPasswordTooShort = errors.New("the password must have at least 12 characters")
	ErrPasswordTooLong  = errors.New("the password is too long")
	// ErrBadHash means a stored record cannot be read. It is a fault of the service, never
	// "wrong password".
	ErrBadHash = errors.New("unreadable password record")
)

// CheckPassword says whether a new password is acceptable.
func CheckPassword(password string) error {
	if utf8.RuneCountInString(password) < MinPasswordLength {
		return ErrPasswordTooShort
	}
	if len(password) > maxPasswordBytes {
		return ErrPasswordTooLong
	}
	return nil
}

// Params are the cost settings of Argon2id.
//
// A password hash is slow on purpose. Someone who steals the database has to pay this cost
// for every guess; Argon2id makes each guess need a set amount of memory as well as time,
// which is what takes away the advantage of graphics cards.
type Params struct {
	Memory  uint32 // kibibytes of memory per hash
	Time    uint32 // passes over that memory
	Threads uint8
}

// DefaultParams is the starting point of the spec: 64 MiB, 3 passes, 2 threads. Measure on the
// real machine with "server argon-bench" and aim for 0.2 to 0.5 second.
var DefaultParams = Params{Memory: 64 * 1024, Time: 3, Threads: 2}

func (p Params) String() string {
	return fmt.Sprintf("m=%d,t=%d,p=%d", p.Memory, p.Time, p.Threads)
}

// ParseParams reads "m=65536,t=3,p=2", the form used in the configuration and inside every
// stored record.
func ParseParams(s string) (Params, error) {
	var p Params
	if _, err := fmt.Sscanf(s, "m=%d,t=%d,p=%d", &p.Memory, &p.Time, &p.Threads); err != nil {
		return Params{}, fmt.Errorf("argon2 parameters %q: want m=65536,t=3,p=2", s)
	}
	// Bounds: a typo must not make a hash take a gigabyte, or no effort at all.
	if p.Memory < 8*1024 || p.Memory > 1024*1024 || p.Time < 1 || p.Time > 20 || p.Threads < 1 || p.Threads > 16 {
		return Params{}, fmt.Errorf("argon2 parameters %q are out of range", s)
	}
	return p, nil
}

const (
	saltLength = 16
	keyLength  = 32
)

// Hasher hashes and checks passwords, a few at a time.
type Hasher struct {
	params Params

	// slots limits how many hashes run at once. Each one takes Params.Memory; without a
	// limit, fifty sign-in attempts sent together would take fifty times that and bring the
	// machine down. A buffered channel makes a counting lock: sending takes a place and
	// blocks when all are taken, receiving gives the place back.
	slots chan struct{}

	// decoy is a record for no password in particular. Checking against it when the account
	// does not exist makes "no such account" take as long as "wrong password", so the time
	// of the answer does not tell which names exist.
	decoy string
}

// NewHasher returns a Hasher that runs at most atOnce hashes at the same time.
func NewHasher(p Params, atOnce int) (*Hasher, error) {
	h := &Hasher{params: p, slots: make(chan struct{}, atOnce)}
	decoy, err := h.Hash(context.Background(), rand.Text())
	if err != nil {
		return nil, err
	}
	h.decoy = decoy
	return h, nil
}

// wait takes a place, or gives up when the caller's context ends (the client went away, the
// service is stopping). The function it returns gives the place back.
func (h *Hasher) wait(ctx context.Context) (release func(), err error) {
	select {
	case h.slots <- struct{}{}:
		return func() { <-h.slots }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Hash returns the record to store for a password: the parameters, a fresh random salt and
// the hash, in the standard text form
//
//	$argon2id$v=19$m=65536,t=3,p=2$<salt>$<hash>
//
// The salt makes two accounts with the same password have different records. The parameters
// travel with each record, so they can be raised later without invalidating anything: old
// records are still checked with the settings they were made with.
func (h *Hasher) Hash(ctx context.Context, password string) (string, error) {
	release, err := h.wait(ctx)
	if err != nil {
		return "", err
	}
	defer release()

	salt := make([]byte, saltLength)
	rand.Read(salt) // never fails: the program stops if the system has no randomness
	key := argon2.IDKey([]byte(password), salt, h.params.Time, h.params.Memory, h.params.Threads, keyLength)

	b64 := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$%s$%s$%s",
		argon2.Version, h.params, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

// Verify says whether password matches a stored record.
func (h *Hasher) Verify(ctx context.Context, record, password string) (bool, error) {
	params, salt, want, err := parse(record)
	if err != nil {
		return false, err
	}
	release, err := h.wait(ctx)
	if err != nil {
		return false, err
	}
	defer release()

	got := argon2.IDKey([]byte(password), salt, params.Time, params.Memory, params.Threads, uint32(len(want)))
	// Compared in constant time: a plain comparison stops at the first different byte, and
	// how long it took would say how many leading bytes were right.
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// VerifyDecoy spends the time of a real check and always fails. Use it when the account does
// not exist.
func (h *Hasher) VerifyDecoy(ctx context.Context, password string) {
	h.Verify(ctx, h.decoy, password)
}

// Outdated says whether a record was made with other settings than the current ones. After a
// successful sign-in, which is the one moment the password is known, such a record is
// replaced.
func (h *Hasher) Outdated(record string) bool {
	params, _, _, err := parse(record)
	return err != nil || params != h.params
}

func parse(record string) (Params, []byte, []byte, error) {
	// "$argon2id$v=19$m=..,t=..,p=..$salt$hash" splits into six parts, the first one empty.
	parts := strings.Split(record, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return Params{}, nil, nil, ErrBadHash
	}
	params, err := ParseParams(parts[3])
	if err != nil {
		return Params{}, nil, nil, ErrBadHash
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	key, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil || len(salt) == 0 || len(key) == 0 {
		return Params{}, nil, nil, ErrBadHash
	}
	return params, salt, key, nil
}
