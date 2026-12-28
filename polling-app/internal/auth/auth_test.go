package auth

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
)

// quick are settings that make a hash take a millisecond. The real ones would make this file
// take a minute; what is tested here does not depend on the cost.
var quick = Params{Memory: 8 * 1024, Time: 1, Threads: 1}

func newHasher(t *testing.T, atOnce int) *Hasher {
	t.Helper()
	h, err := NewHasher(quick, atOnce)
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func TestCheckPassword(t *testing.T) {
	tests := []struct {
		password string
		want     error
	}{
		{"", ErrPasswordTooShort},
		{"onze caract", ErrPasswordTooShort},
		{"douze caract", nil},
		{"éééééééééééé", nil},           // 12 characters, 24 bytes: characters are what counts
		{"éééééé", ErrPasswordTooShort}, // 6 characters, although 12 bytes
		{"123456789012", nil},           // weak, but the rule is length only
		{strings.Repeat("x", 1024), nil},
		{strings.Repeat("x", 1025), ErrPasswordTooLong},
	}
	for _, tt := range tests {
		if got := CheckPassword(tt.password); !errors.Is(got, tt.want) {
			t.Errorf("CheckPassword(%d bytes) = %v, want %v", len(tt.password), got, tt.want)
		}
	}
}

func TestHashAndVerify(t *testing.T) {
	h := newHasher(t, 2)
	ctx := t.Context()

	record, err := h.Hash(ctx, "le cheval de la reine")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(record, "$argon2id$v=19$m=8192,t=1,p=1$") {
		t.Errorf("record = %q, want the standard argon2id form", record)
	}
	if strings.Contains(record, "cheval") {
		t.Error("the record contains the password")
	}

	if ok, err := h.Verify(ctx, record, "le cheval de la reine"); err != nil || !ok {
		t.Errorf("right password: ok = %v, err = %v", ok, err)
	}
	if ok, err := h.Verify(ctx, record, "le cheval de la Reine"); err != nil || ok {
		t.Errorf("wrong password: ok = %v, err = %v", ok, err)
	}

	// The same password hashed twice gives two records: each has its own salt.
	again, _ := h.Hash(ctx, "le cheval de la reine")
	if again == record {
		t.Error("two hashes of the same password are identical: the salt is not random")
	}
}

// A record carries its own settings. After the settings are raised, old records still verify,
// and are reported as outdated so that they get replaced at the next sign-in.
func TestOldRecordsStillVerify(t *testing.T) {
	old := newHasher(t, 2)
	record, _ := old.Hash(t.Context(), "le cheval de la reine")

	stronger, err := NewHasher(Params{Memory: 16 * 1024, Time: 2, Threads: 1}, 2)
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := stronger.Verify(t.Context(), record, "le cheval de la reine"); err != nil || !ok {
		t.Errorf("old record with new settings: ok = %v, err = %v", ok, err)
	}
	if !stronger.Outdated(record) {
		t.Error("an old record is not reported as outdated")
	}
	if old.Outdated(record) {
		t.Error("a current record is reported as outdated")
	}
}

func TestUnreadableRecords(t *testing.T) {
	h := newHasher(t, 2)
	for _, record := range []string{
		"", "plain text", "$argon2i$v=19$m=8192,t=1,p=1$c2FsdA$aGFzaA",
		"$argon2id$v=18$m=8192,t=1,p=1$c2FsdA$aGFzaA", "$argon2id$v=19$m=8192,t=1$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=8192,t=1,p=1$***$aGFzaA", "$argon2id$v=19$m=99999999,t=1,p=1$c2FsdA$aGFzaA",
	} {
		if ok, err := h.Verify(t.Context(), record, "whatever"); ok || !errors.Is(err, ErrBadHash) {
			t.Errorf("record %q: ok = %v, err = %v, want ErrBadHash", record, ok, err)
		}
	}
}

func TestParseParams(t *testing.T) {
	p, err := ParseParams("m=65536,t=3,p=2")
	if err != nil || p != DefaultParams {
		t.Errorf("got %+v, %v, want the defaults", p, err)
	}
	if p.String() != "m=65536,t=3,p=2" {
		t.Errorf("String() = %q", p.String())
	}
	for _, bad := range []string{"", "m=65536", "m=1,t=3,p=2", "m=65536,t=0,p=2", "m=65536,t=3,p=0", "m=9999999,t=3,p=2"} {
		if _, err := ParseParams(bad); err == nil {
			t.Errorf("ParseParams(%q) was accepted", bad)
		}
	}
}

// With one place, a second hash has to wait for the first. The test takes the place by hand,
// which stands for a hash in progress, and checks that a caller waits, gives up when its
// context ends, and gets through once the place is free.
func TestOnlySoManyAtOnce(t *testing.T) {
	h := newHasher(t, 1)
	h.slots <- struct{}{} // a hash is "running"

	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Millisecond)
	defer cancel()
	if _, err := h.Hash(ctx, "le cheval de la reine"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("with every place taken: err = %v, want the context's deadline", err)
	}

	<-h.slots // the running hash ends
	if _, err := h.Hash(t.Context(), "le cheval de la reine"); err != nil {
		t.Errorf("with a free place: %v", err)
	}
	if len(h.slots) != 0 {
		t.Errorf("%d places still taken after the hash returned", len(h.slots))
	}

	// Many at once through two places: all succeed, none is lost.
	h2 := newHasher(t, 2)
	var wg sync.WaitGroup
	for range 16 {
		wg.Go(func() {
			if _, err := h2.Hash(t.Context(), "le cheval de la reine"); err != nil {
				t.Errorf("hash: %v", err)
			}
		})
	}
	wg.Wait()
}

func TestRoles(t *testing.T) {
	if !Admin.Allows(Admin) || !Admin.Allows(MC) || !MC.Allows(MC) {
		t.Error("a role was refused what it may do")
	}
	if MC.Allows(Admin) {
		t.Error("the MC was allowed an admin action")
	}
	if Role("").Allows(MC) || Role("guest").Allows(MC) {
		t.Error("an unknown role was allowed something")
	}
	if a, b := NewToken(), NewToken(); a == b || len(a) < 26 {
		t.Errorf("tokens %q and %q", a, b)
	}
}
