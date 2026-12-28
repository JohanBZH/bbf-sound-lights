package store_test

import (
	"errors"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// The store never sees a password, so any text stands for the hash record here.
const someHash = "$argon2id$v=19$m=8192,t=1,p=1$c2FsdA$aGFzaA"

func newUser(t *testing.T, s *store.Store, name string, role auth.Role) store.User {
	t.Helper()
	u, err := s.CreateUser(t.Context(), name, role, someHash)
	if err != nil {
		t.Fatalf("create %s: %v", name, err)
	}
	return u
}

func signIn(t *testing.T, s *store.Store, u store.User, token string, remembered bool) store.Session {
	t.Helper()
	sess, err := s.CreateSession(t.Context(), u.ID, store.HashToken(token), "iPad, Safari", remembered)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	return sess
}

func TestAccounts(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()

	admin := newUser(t, s, "Johan", auth.Admin)
	if admin.Role != auth.Admin || admin.PasswordHash != someHash {
		t.Errorf("created: %+v", admin)
	}

	// Names are compared without regard to capitals, for sign-in and for uniqueness.
	if got, err := s.UserByName(ctx, "johan"); err != nil || got.ID != admin.ID {
		t.Errorf("by name in lower case: %+v, %v", got, err)
	}
	if _, err := s.CreateUser(ctx, "JOHAN", auth.MC, someHash); !errors.Is(err, store.ErrUserExists) {
		t.Errorf("same name in capitals: err = %v, want ErrUserExists", err)
	}
	if _, err := s.UserByName(ctx, "nobody"); !errors.Is(err, store.ErrNoUser) {
		t.Errorf("unknown name: err = %v, want ErrNoUser", err)
	}
}

func TestTheMCAccount(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	admin := newUser(t, s, "Johan", auth.Admin)

	if _, err := s.MC(ctx); !errors.Is(err, store.ErrNoUser) {
		t.Fatalf("before it is created: err = %v, want ErrNoUser", err)
	}
	mc, err := s.PutMC(ctx, "Maître", someHash)
	if err != nil || mc.Role != auth.MC || mc.Name != "Maître" {
		t.Fatalf("create: %+v, %v", mc, err)
	}
	signIn(t, s, mc, "tablet", true)
	signIn(t, s, admin, "laptop", false)

	// Putting it again renames it and resets its password: same account, and its devices
	// are signed out. The admin's are not.
	again, err := s.PutMC(ctx, "Maîtresse", "other-hash")
	if err != nil || again.ID != mc.ID || again.Name != "Maîtresse" || again.PasswordHash != "other-hash" {
		t.Errorf("reset: %+v, %v", again, err)
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("tablet")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("the MC's tablet after a reset: err = %v, want ErrNoSession", err)
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("laptop")); err != nil {
		t.Errorf("the admin's laptop after the MC's reset: %v", err)
	}

	// The MC cannot take the admin's name.
	if _, err := s.PutMC(ctx, "johan", someHash); !errors.Is(err, store.ErrUserExists) {
		t.Errorf("the admin's name: err = %v, want ErrUserExists", err)
	}
}

func TestSessions(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	now := showTime
	s.Now = func() time.Time { return now }
	mc := newUser(t, s, "Maître", auth.MC)

	plain := signIn(t, s, mc, "phone", false)
	kept := signIn(t, s, mc, "tablet", true)
	if got := plain.ExpiresAt.Sub(now); got != auth.SessionLifetime {
		t.Errorf("a plain session lasts %v, want %v", got, auth.SessionLifetime)
	}
	if got := kept.ExpiresAt.Sub(now); got != auth.RememberLifetime {
		t.Errorf("a remembered device lasts %v, want %v", got, auth.RememberLifetime)
	}

	// The session knows its account.
	got, err := s.SessionByToken(ctx, store.HashToken("tablet"))
	if err != nil || got.UserID != mc.ID || got.UserName != "Maître" || got.Role != auth.MC || !got.Remembered {
		t.Errorf("by token: %+v, %v", got, err)
	}
	if got.Renewed {
		t.Error("a session used a second after sign-in was renewed")
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("made up")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("unknown token: err = %v, want ErrNoSession", err)
	}

	// Thirteen hours later: the plain session is over, the remembered one is pushed forward.
	now = now.Add(13 * time.Hour)
	if _, err := s.SessionByToken(ctx, store.HashToken("phone")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("plain session after 13 hours: err = %v, want ErrNoSession", err)
	}
	got, err = s.SessionByToken(ctx, store.HashToken("tablet"))
	if err != nil || !got.Renewed || !got.ExpiresAt.Equal(now.Add(auth.RememberLifetime)) {
		t.Errorf("remembered device after 13 hours: %+v, %v", got, err)
	}

	// Used every month, a remembered device never expires...
	for range 6 {
		now = now.Add(30 * 24 * time.Hour)
		if _, err := s.SessionByToken(ctx, store.HashToken("tablet")); err != nil {
			t.Fatalf("used every 30 days: %v", err)
		}
	}
	// ...and left in a drawer for 91 days, it does.
	now = now.Add(91 * 24 * time.Hour)
	if _, err := s.SessionByToken(ctx, store.HashToken("tablet")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("after 91 days unused: err = %v, want ErrNoSession", err)
	}

	if n, err := s.PurgeSessions(ctx); err != nil || n != 2 {
		t.Errorf("purge removed %d sessions (%v), want 2", n, err)
	}
}

func TestSigningOutAndForgetting(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	mc := newUser(t, s, "Maître", auth.MC)
	signIn(t, s, mc, "phone", false)
	tablet := signIn(t, s, mc, "tablet", true)

	list, err := s.Sessions(ctx)
	if err != nil || len(list) != 2 {
		t.Fatalf("list: %d sessions, %v", len(list), err)
	}

	// The browser signs itself out.
	if err := s.DeleteSession(ctx, store.HashToken("phone")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("phone")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("after sign-out: err = %v", err)
	}

	// The admin forgets a lost tablet.
	if err := s.ForgetSession(ctx, tablet.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("tablet")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("after being forgotten: err = %v", err)
	}
	if err := s.ForgetSession(ctx, tablet.ID); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("forgetting twice: err = %v, want ErrNoSession", err)
	}
}

func TestANewPasswordSignsEveryDeviceOut(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	mc := newUser(t, s, "Maître", auth.MC)
	other := newUser(t, s, "Johan", auth.Admin)
	signIn(t, s, mc, "phone", false)
	signIn(t, s, mc, "tablet", true)
	signIn(t, s, other, "laptop", false)

	if err := s.SetPassword(ctx, mc.ID, "new-hash"); err != nil {
		t.Fatal(err)
	}
	if u, _ := s.UserByName(ctx, "Maître"); u.PasswordHash != "new-hash" {
		t.Errorf("stored hash = %q", u.PasswordHash)
	}
	for _, token := range []string{"phone", "tablet"} {
		if _, err := s.SessionByToken(ctx, store.HashToken(token)); !errors.Is(err, store.ErrNoSession) {
			t.Errorf("%s after the password changed: err = %v, want ErrNoSession", token, err)
		}
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("laptop")); err != nil {
		t.Errorf("another account's session: %v", err)
	}
	if err := s.SetPassword(ctx, 999, "x"); !errors.Is(err, store.ErrNoUser) {
		t.Errorf("unknown account: err = %v, want ErrNoUser", err)
	}

	// Rehash keeps the sessions: the password did not change, only its record.
	signIn(t, s, mc, "phone again", false)
	if err := s.Rehash(ctx, mc.ID, "stronger-hash"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionByToken(ctx, store.HashToken("phone again")); err != nil {
		t.Errorf("after a rehash: %v", err)
	}
}
