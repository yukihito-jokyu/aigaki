package access_test

import (
	"errors"
	"reflect"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"aigaki/internal/usecase/access"
)

const (
	codex  access.Source = "2DC432GLL2/codex"
	claude access.Source = "Q6L2SF6YDW/com.anthropic.claude-code"
	limit                = 30 * time.Second
)

var question = access.Question{Source: codex, File: "a"}

type memory struct {
	permissions    []access.Permission
	reading, write error
}

func (m *memory) Permissions() ([]access.Permission, error) {
	return slices.Clone(m.permissions), m.reading
}

func (m *memory) SetPermission(p access.Permission) error {
	if m.write != nil {
		return m.write
	}
	m.permissions = slices.DeleteFunc(m.permissions, func(old access.Permission) bool { return old.Question == p.Question })
	m.permissions = append(m.permissions, p)
	return nil
}

func (m *memory) RemovePermission(q access.Question) error {
	if m.write != nil {
		return m.write
	}
	m.permissions = slices.DeleteFunc(m.permissions, func(old access.Permission) bool { return old.Question == q })
	return nil
}

func ask(a *access.Access, q access.Question, need access.Level) <-chan error {
	answer := make(chan error, 1)
	go func() { answer <- a.Check(q.Source, q.File, need) }()
	synctest.Wait()
	return answer
}

func set(t *testing.T, a *access.Access, q access.Question, level access.Level) {
	t.Helper()
	if err := a.Set(access.Permission{Question: q, Level: level}); err != nil {
		t.Fatal(err)
	}
	synctest.Wait()
}

func revoke(t *testing.T, a *access.Access, q access.Question) {
	t.Helper()
	if err := a.Revoke(q); err != nil {
		t.Fatal(err)
	}
	synctest.Wait()
}

func asked(t *testing.T, a *access.Access, want ...access.Question) {
	t.Helper()
	state, err := a.State()
	if err != nil || !slices.Equal(state.Questions, want) {
		t.Errorf("出ている確認 = %v, %v, want %v", state.Questions, err, want)
	}
}

func silent(int) {}

func TestRequestsWaitForOneAnswer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		read, change := ask(a, question, access.ReadOnly), ask(a, question, access.Editable)
		asked(t, a, question)
		if len(read)+len(change) != 0 {
			t.Fatal("人が答える前に、依頼が進んだ")
		}
		set(t, a, access.Question{Source: claude, File: "a"}, access.Editable)
		set(t, a, access.Question{Source: codex, File: "b"}, access.Editable)
		if len(read)+len(change) != 0 {
			t.Fatal("ほかの接続元かファイルへの答えで、依頼が進んだ")
		}
		asked(t, a, question)
		set(t, a, question, access.ReadOnly)
		if len(read) != 1 || len(change) != 1 {
			t.Fatal("人が答えた後も、依頼が進まない")
		}
		if err := <-read; err != nil {
			t.Errorf("閲覧のみを許可した後の取得 = %v", err)
		}
		if err := <-change; err != access.ErrReadOnly {
			t.Errorf("閲覧のみを許可した後の変更 = %v", err)
		}
		asked(t, a)
	})
}

func TestQuestionsStayInTheOrderTheyArrived(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		first, second, third := access.Question{Source: codex, File: "b"}, access.Question{Source: claude, File: "c"}, question
		for _, q := range []access.Question{first, second, third, first} {
			ask(a, q, access.ReadOnly)
		}
		asked(t, a, first, second, third)
		set(t, a, first, access.Editable)
		asked(t, a, second, third)
		a.Stop()
	})
}

func TestLevelDecidesWhatIsAllowed(t *testing.T) {
	for _, c := range []struct {
		level, need access.Level
		want        error
	}{
		{access.Denied, access.ReadOnly, access.ErrDenied},
		{access.Denied, access.Editable, access.ErrDenied},
		{access.ReadOnly, access.ReadOnly, nil},
		{access.ReadOnly, access.Editable, access.ErrReadOnly},
		{access.Editable, access.ReadOnly, nil},
		{access.Editable, access.Editable, nil},
	} {
		a := access.New(&memory{permissions: []access.Permission{{Question: question, Level: c.level}}}, 0, silent)
		if err := a.Check(codex, "a", c.need); err != c.want {
			t.Errorf("%s のファイルに %s が要る依頼 = %v, want %v", c.level, c.need, err, c.want)
		}
		asked(t, a)
	}
}

func TestRevokedFileIsAskedAgain(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		set(t, a, question, access.Editable)
		revoke(t, a, question)
		asked(t, a)
		again := ask(a, question, access.ReadOnly)
		asked(t, a, question)
		if len(again) != 0 {
			t.Fatalf("解除した後の依頼が、人に尋ねずに終わった: %v", <-again)
		}
		set(t, a, question, access.ReadOnly)
		if err := <-again; err != nil {
			t.Errorf("もう一度許可した依頼 = %v", err)
		}

		revoke(t, a, question)
		refused := ask(a, question, access.ReadOnly)
		set(t, a, question, access.Denied)
		if err := <-refused; err != access.ErrDenied {
			t.Errorf("もう一度尋ねて許可しなかった依頼 = %v", err)
		}
		for range 2 {
			if err := a.Check(codex, "a", access.ReadOnly); err != access.ErrDenied {
				t.Errorf("許可しなかった後の依頼 = %v", err)
			}
		}
		asked(t, a)
	})
}

func TestRequestsBeforeTheRevocationAreRefused(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		other := access.Question{Source: claude, File: "a"}
		before, others := ask(a, question, access.ReadOnly), ask(a, other, access.ReadOnly)
		revoke(t, a, question)
		asked(t, a, other)
		after := ask(a, question, access.ReadOnly)
		set(t, a, question, access.Editable)
		set(t, a, other, access.Editable)
		if err := <-before; err != access.ErrDenied {
			t.Errorf("解除の前から待っていた依頼 = %v", err)
		}
		if err := errors.Join(<-after, <-others); err != nil {
			t.Errorf("解除の後の依頼と、ほかの接続元の依頼 = %v", err)
		}

		revoke(t, a, question)
		answered := ask(a, question, access.ReadOnly)
		if err := a.Set(access.Permission{Question: question, Level: access.Editable}); err != nil {
			t.Fatal(err)
		}
		revoke(t, a, question)
		asked(t, a)
		if err := <-answered; err != nil && err != access.ErrDenied {
			t.Errorf("許可した直後に解除した依頼 = %v", err)
		}
	})
}

func TestQuestionOutlivesTheWait(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		started := time.Now()
		if err := a.Check(codex, "a", access.ReadOnly); err != access.ErrUnanswered || time.Since(started) != limit {
			t.Errorf("答えのない依頼 = %v, %s, want %s", err, time.Since(started), limit)
		}
		asked(t, a, question)
		set(t, a, question, access.Editable)
		if err := a.Check(codex, "a", access.ReadOnly); err != nil {
			t.Errorf("後から許可した後の依頼 = %v", err)
		}
	})
}

func TestStoppingEndsTheWait(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := access.New(&memory{}, limit, silent)
		answer := ask(a, question, access.ReadOnly)
		started := time.Now()
		a.Stop()
		if err := <-answer; err != access.ErrUnanswered || time.Since(started) != 0 {
			t.Errorf("アプリを終えたときの依頼 = %v, %s 後", err, time.Since(started))
		}
	})
}

func TestUnreadablePermissionsRefuse(t *testing.T) {
	broken := errors.New("読めない")
	a := access.New(&memory{reading: broken, permissions: []access.Permission{{Question: question, Level: access.Editable}}}, 0, silent)
	if err := a.Check(codex, "a", access.ReadOnly); !errors.Is(err, broken) || errors.Is(err, access.ErrUnanswered) {
		t.Errorf("許可を読めないときの依頼 = %v", err)
	}
}

func TestUnwrittenAnswerKeepsTheQuestion(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		storage := &memory{write: errors.New("書けない")}
		a := access.New(storage, limit, silent)
		answer := ask(a, question, access.ReadOnly)
		if err := a.Set(access.Permission{Question: question, Level: access.Editable}); err != storage.write {
			t.Errorf("書けない答え = %v", err)
		}
		if err := a.Revoke(question); err != storage.write {
			t.Errorf("書けない解除 = %v", err)
		}
		synctest.Wait()
		if len(answer) != 0 {
			t.Error("書けない答えか解除で、依頼が進んだ")
		}
		asked(t, a, question)
		a.Stop()
		<-answer
	})
}

func TestEveryChangeIsNumbered(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var sent []int
		a := access.New(&memory{}, limit, func(sequence int) { sent = append(sent, sequence) })
		answer := ask(a, question, access.ReadOnly)
		set(t, a, question, access.Editable)
		<-answer
		revoke(t, a, question)
		state, err := a.State()
		want := access.State{Permissions: []access.Permission{}, Sequence: 3}
		if err != nil || !reflect.DeepEqual(state, want) || !slices.Equal(sent, []int{1, 2, 3}) {
			t.Errorf("状態 = %+v, %v、通知 = %v, want %+v", state, err, sent, want)
		}
	})
}
