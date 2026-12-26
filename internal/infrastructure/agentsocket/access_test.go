package agentsocket_test

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const denied = "人が、このファイルを許可していません"

func (s *studio) questions() []access.Question {
	s.t.Helper()
	return must[access.State](s.t)(s.access.State()).Questions
}

func (s *studio) asks(id document.FileID) {
	s.t.Helper()
	question := access.Question{Source: s.source, File: id}
	for connection, call := range s.callers {
		answer := make(chan string, 1)
		go func() { answer <- call(byID(id)) }()
		for !slices.Contains(s.questions(), question) {
			select {
			case got := <-answer:
				s.t.Fatalf("%s の依頼が、人に尋ねずに終わった: %s", connection, got)
			case <-time.After(time.Millisecond):
			}
		}
		s.access.Stop()
		if got := <-answer; !strings.Contains(got, `"state":"awaiting_permission","done":false`) || strings.Contains(got, string(id)) {
			s.t.Errorf("%s の、人が答えていない依頼 = %s", connection, got)
		}
		s.access = access.New(s.storage, 5*time.Second, func(int) {})
		s.use(s.Workspace, s.source)
	}
}

func TestFirstRequestWaitsForThePerson(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("", "会員")
	for connection, call := range s.callers {
		id := must[document.FileID](t)(s.CreateFile(folder, connection))
		s.open(id)
		answer := make(chan string, 1)
		go func() { answer <- call(current) }()
		for len(s.questions()) == 0 {
			time.Sleep(time.Millisecond)
		}
		s.open(s.file(folder, "次"))
		if len(answer) != 0 {
			t.Fatalf("%s の依頼が、許可の前に進んだ: %s", connection, <-answer)
		}
		s.allow(id, access.ReadOnly)
		if got := <-answer; got != byID(id) {
			t.Errorf("%s で、待つ間に別のファイルを開き、許可した応答 = %s, want %s", connection, got, id)
		}
		s.close(id)
	}
}

func TestPermissionBelongsToTheProductAndTheFile(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("", "会員")
	id, other := s.file(folder, "画面"), must[document.FileID](t)(s.CreateFile(folder, "一覧"))
	s.finds(byID(id), id)
	s.asks(other)
	s.use(s.Workspace, claude)
	s.asks(id)
	s.allow(id, access.Denied)
	s.refusesWith(agent.AccessDenied, byID(id), denied, "AI接続")
	s.use(s.Workspace, codex)
	s.finds(byID(id), id)
	if err := s.access.Revoke(access.Question{Source: codex, File: id}); err != nil {
		t.Fatal(err)
	}
	s.asks(id)
	s.allow(id, access.ReadOnly)
	s.finds(byID(id), id)
}

func TestImportedCopyHasNoPermission(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("", "会員")
	id := s.file(folder, "画面")
	body := func(id document.FileID) string { return filepath.Join(s.path, "documents", string(id)+".aigaki") }
	outside := filepath.Join(t.TempDir(), "画面.aigaki")
	if err := os.CopyFS(filepath.Dir(outside), os.DirFS(filepath.Dir(body(id)))); err != nil {
		t.Fatal(err)
	}
	outside = filepath.Join(filepath.Dir(outside), string(id)+".aigaki")

	copied := must[document.FileID](t)(s.Import(outside, folder))
	if copied == id {
		t.Fatal("識別子が重なる取り込みで、同じ識別子になった")
	}
	s.asks(copied)
	s.open(id)
	s.asks(must[session.Snapshot](t)(s.SaveAs(id, "別名")).Document.ID())
	s.finds(byID(id), id)

	if err := os.Remove(body(id)); err != nil {
		t.Fatal(err)
	}
	s.restart()
	again := must[document.FileID](t)(s.Import(outside, folder))
	if again == id {
		t.Fatal("本体のないファイルの識別子を使い直した")
	}
	s.asks(again)
}

func TestMovedFileHasNoPermissionAfterTheIndexIsLost(t *testing.T) {
	s := newStudio(t)
	id := s.file(s.folder("", "会員"), "画面")
	outside := filepath.Join(t.TempDir(), "画面.aigaki")
	if err := errors.Join(
		os.Rename(filepath.Join(s.path, "documents", string(id)+".aigaki"), outside),
		s.storage.Close(),
		os.Remove(filepath.Join(s.path, "catalog.sqlite")),
	); err != nil {
		t.Fatal(err)
	}
	s.restart()
	if imported := must[document.FileID](t)(s.Import(outside, "")); imported != id {
		t.Fatalf("取り込んだファイルの識別子 = %s, want 元と同じ %s", imported, id)
	}
	s.asks(id)
}

func (s *studio) restart() {
	s.t.Helper()
	s.storage.Close()
	s.storage = must[*appfolder.Folder](s.t)(appfolder.Open(s.path))
	s.t.Cleanup(func() { s.storage.Close() })
	s.session = session.New(func(session.Change) {})
	s.Workspace = must[*workspace.Workspace](s.t)(workspace.Open(s.storage, s.session))
	s.access = access.New(s.storage, 5*time.Second, func(int) {})
	s.use(s.Workspace, codex)
}

func TestRequestsCannotChangePermissions(t *testing.T) {
	s := newStudio(t)
	id := s.file(s.folder("", "会員"), "画面")
	s.allow(id, access.ReadOnly)
	before := must[access.State](t)(s.access.State()).Permissions
	for _, operation := range agent.Operations {
		for _, input := range []string{`{}`, byID(id), `{"fileId":"` + string(id) + `","level":"editable"}`} {
			s.app.Do(codex, agent.Request{Operation: operation.Name, Input: json.RawMessage(input)})
		}
	}
	if after := must[access.State](t)(s.access.State()).Permissions; !slices.Equal(after, before) {
		t.Errorf("AI からの依頼の後の許可 = %v, want %v", after, before)
	}
}

func TestUnidentifiedSourceNeverReachesTheApp(t *testing.T) {
	release := make(chan struct{})
	t.Cleanup(func() { close(release) })
	for _, c := range []struct {
		name     string
		identify func(agentsocket.Token) (access.Source, error)
		reason   string
		within   time.Duration
	}{
		{"補助プログラムでない", func(agentsocket.Token) (access.Source, error) { return "", agentsocket.ErrNotHelper }, "同梱した補助プログラム", 2 * time.Second},
		{"製品が見つからない", func(agentsocket.Token) (access.Source, error) { return "", agentsocket.ErrNoProduct }, "登録した製品", 2 * time.Second},
		{"確認が終わらない", func(agentsocket.Token) (access.Source, error) { <-release; return codex, nil }, "3 秒", 5 * time.Second},
	} {
		folder := shortFolder(t)
		reached := false
		client := agentsocket.Client{Folder: folder, Timeout: 2 * time.Second, Reply: 10 * time.Second, Launch: func() error {
			go agentsocket.Serve(folder, c.identify, func(access.Source, agent.Request) agent.Response {
				reached = true
				return agent.Response{}
			})
			return nil
		}}
		started := time.Now()
		response := client.Call(status)
		if response.Error != agent.SourceRejected || response.Executed == nil || *response.Executed || !strings.Contains(response.Reason, c.reason) || !strings.Contains(response.Reason, "Codex か Claude Code から") {
			t.Errorf("%sときの応答 = %+v", c.name, response)
		}
		if waited := time.Since(started); reached || waited > c.within {
			t.Errorf("%sとき、処理に渡した = %v、待った時間 = %s", c.name, reached, waited)
		}
	}
}
