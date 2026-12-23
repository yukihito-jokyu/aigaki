package agentsocket_test

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/mcpserver"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

type studio struct {
	*workspace.Workspace
	t       *testing.T
	storage *appfolder.Folder
	session *session.Session
	shop    workspace.ProjectID
	answer  func(agent.Request) agent.Response
	callers map[string]func(input string) string
}

func newStudio(t *testing.T) *studio {
	t.Helper()
	path := shortFolder(t)
	s := &studio{t: t, session: session.New(func(session.Change) {})}
	s.storage = must[*appfolder.Folder](t)(appfolder.Open(path))
	t.Cleanup(func() { s.storage.Close() })
	s.Workspace = must[*workspace.Workspace](t)(workspace.Open(s.storage, s.session))
	s.shop = must[workspace.ProjectID](t)(s.CreateProject("店"))

	s.answer = (&agent.App{Workspace: s.Workspace}).Do
	client := agentsocket.Client{Folder: path, Timeout: 5 * time.Second, Launch: func() error {
		go func() {
			t.Log(agentsocket.Serve(path, func(request agent.Request) agent.Response { return s.answer(request) }))
		}()
		return nil
	}}
	ours, theirs := mcp.NewInMemoryTransports()
	go mcpserver.Run(t.Context(), ours, client.Call)
	connected := must[*mcp.ClientSession](t)(mcp.NewClient(&mcp.Implementation{Name: "test", Version: "0"}, nil).Connect(t.Context(), theirs, nil))
	t.Cleanup(func() { connected.Close() })
	s.callers = map[string]func(string) string{
		"コマンドライン": func(input string) string {
			response := client.Call(agent.Request{Operation: "document.inspect", Input: json.RawMessage(input)})
			return string(must[[]byte](t)(json.Marshal(response)))
		},
		"MCP": func(input string) string {
			result := must[*mcp.CallToolResult](t)(connected.CallTool(t.Context(), &mcp.CallToolParams{Name: "document_inspect", Arguments: json.RawMessage(input)}))
			return result.Content[0].(*mcp.TextContent).Text
		},
	}
	return s
}

func must[T any](t *testing.T) func(T, error) T {
	return func(value T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
}

func (s *studio) folder(parent workspace.FolderID, name string) workspace.FolderID {
	s.t.Helper()
	return must[workspace.FolderID](s.t)(s.CreateFolder(s.shop, parent, name))
}

func (s *studio) file(folder workspace.FolderID, name string) document.FileID {
	s.t.Helper()
	return must[document.FileID](s.t)(s.CreateFile(folder, name))
}

func (s *studio) open(id document.FileID) {
	s.t.Helper()
	version := must[session.Snapshot](s.t)(s.storage.Load(id))
	must[session.Snapshot](s.t)(s.session.Open(version.Document.Contents(), version.Revision))
}

func (s *studio) close(id document.FileID) {
	s.t.Helper()
	must[session.Snapshot](s.t)(s.session.Close(id))
}

func (s *studio) finds(input string, want document.FileID) {
	s.t.Helper()
	for connection, call := range s.callers {
		if got := call(input); got != fmt.Sprintf(`{"fileId":%q}`, want) {
			s.t.Errorf("%s で %s を指定した応答 = %s, want %s", connection, input, got, want)
		}
	}
}

func (s *studio) refuses(input, reason string) {
	s.t.Helper()
	index := must[workspace.Index](s.t)(s.List())
	open := s.session.List()
	for connection, call := range s.callers {
		text := call(input)
		var response agent.Response
		if err := json.Unmarshal([]byte(text), &response); err != nil {
			s.t.Fatal(err)
		}
		explained := strings.Contains(response.Reason, reason) && strings.Contains(response.Reason, "人がアプリでファイルを開いてから")
		if response.Error != agent.TargetUnresolved || response.Executed == nil || *response.Executed || response.FileID != "" || !explained {
			s.t.Errorf("%s で %s を指定した応答 = %s, want TARGET_UNRESOLVED、未実行、「%s」と次にすることを含む理由", connection, input, text, reason)
		}
	}
	if now := must[workspace.Index](s.t)(s.List()); !reflect.DeepEqual(now, index) || !reflect.DeepEqual(s.session.List(), open) {
		s.t.Errorf("%s を断った後に、一覧か開いているファイルが変わった", input)
	}
}

func byID(id document.FileID) string { return fmt.Sprintf(`{"fileId":%q}`, id) }

const current = `{"current":true}`

func TestThreeWaysPointToTheSameFile(t *testing.T) {
	s := newStudio(t)
	member := s.folder("", "会員")
	signup := s.folder(member, "登録")
	slash := s.folder("", "会員/登録")
	twin := s.folder("", "会員")
	for _, c := range []struct {
		id   document.FileID
		path string
	}{
		{s.file(member, "画面"), `{"path":["店","会員","画面"]}`},
		{s.file(signup, "画面"), `{"path":["店","会員","登録","画面"]}`},
		{s.file(slash, "画面"), `{"path":["店","会員/登録","画面"]}`},
		{s.file(member, "登録/画面"), `{"path":["店","会員","登録/画面"]}`},
		{s.file(twin, "一覧"), `{"path":["店","会員","一覧"]}`},
	} {
		s.open(c.id)
		s.finds(c.path, c.id)
		s.finds(byID(c.id), c.id)
		s.finds(current, c.id)
		s.close(c.id)
	}
}

func TestMovedFileKeepsItsIdentifier(t *testing.T) {
	s := newStudio(t)
	from, to := s.folder("", "会員登録"), s.folder("", "購入手続き")
	id := s.file(from, "画面")
	s.finds(byID(id), id)
	if err := s.MoveFile(id, to); err != nil {
		t.Fatal(err)
	}
	s.finds(byID(id), id)
	s.finds(`{"path":["店","購入手続き","画面"]}`, id)
	s.refuses(`{"path":["店","会員登録","画面"]}`, "見つかりません")
}

func TestUnresolvedTargetsChangeNothing(t *testing.T) {
	s := newStudio(t)
	first, second := s.folder("", "会員"), s.folder("", "会員")
	twins := s.folder("", "双子")
	s.file(first, "画面")
	s.file(second, "画面")
	s.file(twins, "一覧")
	s.file(twins, "一覧")
	stray := s.file(twins, "置き先なし")
	if err := s.storage.Place(stray, ""); err != nil {
		t.Fatal(err)
	}
	s.refuses(current, "開かれていません")
	s.open(stray)
	s.finds(byID(stray), stray)
	s.refuses(`{"path":["置き先なし"]}`, "見つかりません")
	s.refuses(`{"path":["店","双子","一覧"]}`, "複数あります")
	s.refuses(`{"path":["店","会員","画面"]}`, "複数あります")
	s.refuses(`{"path":["店","双子","ない"]}`, "見つかりません")
	s.refuses(`{"fileId":"NONE"}`, "見つかりません")
}

func TestTargetStaysWhenAnotherFileIsOpened(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("", "会員")
	do := s.answer
	for connection, call := range s.callers {
		before, after := s.file(folder, connection), s.file(folder, connection)
		s.open(before)
		s.answer = func(request agent.Request) agent.Response {
			response := do(request)
			s.open(after)
			s.close(before)
			return response
		}
		if got := call(current); got != byID(before) {
			t.Errorf("%s: 依頼の後に別のファイルを開いた応答 = %s, want %s", connection, got, before)
		}
		s.answer = do
		s.finds(byID(before), before)
		s.finds(current, after)
		s.close(after)
	}
}

func TestCurrentFileIsTheOneNotYetClosed(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("", "会員")
	editing, chosen := s.file(folder, "編集中"), s.file(folder, "選んだ")
	s.open(editing)
	s.open(chosen)
	s.finds(current, editing)
	s.close(editing)
	s.finds(current, chosen)
}
