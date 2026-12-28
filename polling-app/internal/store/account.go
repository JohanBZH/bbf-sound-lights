package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
)

var (
	ErrUserExists = errors.New("an account already has this name")
	ErrNoUser     = errors.New("no such account")
	ErrNoSession  = errors.New("not signed in")
)

// User is an account.
type User struct {
	ID           int64
	Name         string
	Role         auth.Role
	PasswordHash string // the whole Argon2id record, never sent anywhere
}

func scanUser(row scanner) (User, error) {
	var u User
	var role string
	err := row.Scan(&u.ID, &u.Name, &role, &u.PasswordHash)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNoUser
	}
	u.Role = auth.Role(role)
	return u, err
}

const userColumns = "id, name, role, password_hash"

// CreateUser adds an account. The password arrives already hashed: the store never sees one.
func (s *Store) CreateUser(ctx context.Context, name string, role auth.Role, passwordHash string) (User, error) {
	var created User
	err := s.tx(ctx, func(tx *sql.Tx) error {
		if _, err := scanUser(tx.QueryRowContext(ctx,
			"SELECT "+userColumns+" FROM user WHERE name = ?", name)); err == nil {
			return ErrUserExists
		} else if !errors.Is(err, ErrNoUser) {
			return err
		}
		res, err := tx.ExecContext(ctx,
			"INSERT INTO user (name, role, password_hash, created_at) VALUES (?, ?, ?, ?)",
			name, string(role), passwordHash, s.Now().Unix())
		if err != nil {
			return fmt.Errorf("insert user: %w", err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		created, err = scanUser(tx.QueryRowContext(ctx, "SELECT "+userColumns+" FROM user WHERE id = ?", id))
		return err
	})
	return created, err
}

// UserByName finds an account by its name, whatever the capitals.
func (s *Store) UserByName(ctx context.Context, name string) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, "SELECT "+userColumns+" FROM user WHERE name = ?", name))
}

// MC returns the MC's account, or ErrNoUser when the admin has not created it yet. There is
// one MC account.
func (s *Store) MC(ctx context.Context) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		"SELECT "+userColumns+" FROM user WHERE role = 'mc' ORDER BY id LIMIT 1"))
}

// PutMC creates the MC's account, or gives the existing one a new name and password. Either
// way every device signed in as MC is signed out.
func (s *Store) PutMC(ctx context.Context, name, passwordHash string) (User, error) {
	var mc User
	err := s.tx(ctx, func(tx *sql.Tx) error {
		existing, err := scanUser(tx.QueryRowContext(ctx,
			"SELECT "+userColumns+" FROM user WHERE role = 'mc' ORDER BY id LIMIT 1"))
		if err != nil && !errors.Is(err, ErrNoUser) {
			return err
		}
		// The name must not belong to another account.
		other, err2 := scanUser(tx.QueryRowContext(ctx, "SELECT "+userColumns+" FROM user WHERE name = ?", name))
		if err2 == nil && other.ID != existing.ID {
			return ErrUserExists
		} else if err2 != nil && !errors.Is(err2, ErrNoUser) {
			return err2
		}

		id := existing.ID
		if errors.Is(err, ErrNoUser) {
			res, err := tx.ExecContext(ctx,
				"INSERT INTO user (name, role, password_hash, created_at) VALUES (?, 'mc', ?, ?)",
				name, passwordHash, s.Now().Unix())
			if err != nil {
				return fmt.Errorf("insert mc: %w", err)
			}
			if id, err = res.LastInsertId(); err != nil {
				return err
			}
		} else {
			if _, err := tx.ExecContext(ctx,
				"UPDATE user SET name = ?, password_hash = ? WHERE id = ?", name, passwordHash, id); err != nil {
				return fmt.Errorf("update mc: %w", err)
			}
			if _, err := tx.ExecContext(ctx, "DELETE FROM session WHERE user = ?", id); err != nil {
				return err
			}
		}
		if mc, err = scanUser(tx.QueryRowContext(ctx, "SELECT "+userColumns+" FROM user WHERE id = ?", id)); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return mc, err
}

// SetPassword changes the password of an account and signs out every device of that account:
// whoever knew the old password, or held a session opened with it, is out.
func (s *Store) SetPassword(ctx context.Context, userID int64, passwordHash string) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, "UPDATE user SET password_hash = ? WHERE id = ?", passwordHash, userID)
		if err != nil {
			return fmt.Errorf("set password: %w", err)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrNoUser
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM session WHERE user = ?", userID); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
}

// Rehash replaces the stored record of a password that has just been verified, after the cost
// settings were raised. The password is the same, so nobody is signed out.
func (s *Store) Rehash(ctx context.Context, userID int64, passwordHash string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE user SET password_hash = ? WHERE id = ?", passwordHash, userID)
	return err
}

// ---------- Sessions ----------

// Session is a signed-in browser or app, with the account it belongs to.
type Session struct {
	ID         int64
	UserID     int64
	UserName   string
	Role       auth.Role
	Label      string
	Remembered bool
	CreatedAt  time.Time
	LastSeenAt time.Time
	ExpiresAt  time.Time
	// Renewed is set by SessionByToken when it has just pushed the end date forward, so
	// that the caller can push the cookie's end date forward too.
	Renewed bool
}

const sessionColumns = `session.id, session.user, user.name, user.role, session.label,
	session.remembered, session.created_at, session.last_seen_at, session.expires_at`

func scanSession(row scanner) (Session, error) {
	var (
		sess                       Session
		role                       string
		created, lastSeen, expires int64
	)
	err := row.Scan(&sess.ID, &sess.UserID, &sess.UserName, &role, &sess.Label,
		&sess.Remembered, &created, &lastSeen, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrNoSession
	}
	sess.Role = auth.Role(role)
	sess.CreatedAt, sess.LastSeenAt, sess.ExpiresAt = fromUnix(created), fromUnix(lastSeen), fromUnix(expires)
	return sess, err
}

// CreateSession records a sign-in. remembered decides how long it lasts (see package auth).
func (s *Store) CreateSession(ctx context.Context, userID int64, token TokenHash, label string, remembered bool) (Session, error) {
	now := s.Now()
	life := auth.SessionLifetime
	if remembered {
		life = auth.RememberLifetime
	}
	var created Session
	err := s.tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`INSERT INTO session (token_hash, user, label, remembered, created_at, last_seen_at, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			string(token), userID, label, remembered, now.Unix(), now.Unix(), now.Add(life).Unix())
		if err != nil {
			return fmt.Errorf("insert session: %w", err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if created, err = scanSession(tx.QueryRowContext(ctx,
			"SELECT "+sessionColumns+" FROM session JOIN user ON user.id = session.user WHERE session.id = ?", id)); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return created, err
}

// renewAfter is how stale "last seen" may get before it is written again. Writing it at every
// request would turn every read of the admin page into a write to the database.
const renewAfter = time.Hour

// SessionByToken returns the session a token belongs to, or ErrNoSession when there is none or
// it has expired. For a remembered device it also pushes the end date forward, at most once an
// hour.
func (s *Store) SessionByToken(ctx context.Context, token TokenHash) (Session, error) {
	now := s.Now()
	var sess Session
	err := s.tx(ctx, func(tx *sql.Tx) error {
		var err error
		sess, err = scanSession(tx.QueryRowContext(ctx,
			"SELECT "+sessionColumns+` FROM session JOIN user ON user.id = session.user
			 WHERE session.token_hash = ? AND session.expires_at > ?`, string(token), now.Unix()))
		if err != nil {
			return err
		}
		if now.Sub(sess.LastSeenAt) < renewAfter {
			return nil
		}
		sess.LastSeenAt = now
		if sess.Remembered {
			sess.ExpiresAt = now.Add(auth.RememberLifetime)
			sess.Renewed = true
		}
		_, err = tx.ExecContext(ctx,
			"UPDATE session SET last_seen_at = ?, expires_at = ? WHERE id = ?",
			now.Unix(), sess.ExpiresAt.Unix(), sess.ID)
		return err
	})
	return sess, err
}

// DeleteSession signs out the browser that holds this token.
func (s *Store) DeleteSession(ctx context.Context, token TokenHash) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE token_hash = ?", string(token))
	if err != nil {
		return err
	}
	return bumpStaff(ctx, s.db)
}

// Sessions lists the sign-ins that are still valid, most recently used first.
func (s *Store) Sessions(ctx context.Context) ([]Session, error) {
	rows, err := s.db.QueryContext(ctx,
		"SELECT "+sessionColumns+` FROM session JOIN user ON user.id = session.user
		 WHERE session.expires_at > ? ORDER BY session.last_seen_at DESC, session.id DESC`, s.Now().Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Session{}
	for rows.Next() {
		sess, err := scanSession(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, sess)
	}
	return list, rows.Err()
}

// ForgetSession signs out one device, chosen by the admin in the list. This is how a lost
// tablet is handled.
func (s *Store) ForgetSession(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE id = ?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNoSession
	}
	return bumpStaff(ctx, s.db)
}

// PurgeSessions deletes the sessions that have expired, and reports how many.
func (s *Store) PurgeSessions(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE expires_at <= ?", s.Now().Unix())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
