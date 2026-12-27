package agentsocket_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/mcpserver"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

type studio struct {
	*workspace.Workspace
	t       *testing.T
	path    string
	storage *appfolder.Folder
	session *session.Session
	shop    workspace.ProjectID
	access  *access.Access
	mu      sync.Mutex
	app     *agent.App
	source  access.Source
	tools   *mcp.ClientSession
	callers map[string]func(input string) string
}

func newStudio(t *testing.T) *studio {
	t.Helper()
	path := shortFolder(t)
	s := &studio{t: t, path: path, session: session.New(func(session.Change) {})}
	s.storage = must[*appfolder.Folder](t)(appfolder.Open(path))
	t.Cleanup(func() { s.storage.Close() })
	s.Workspace = must[*workspace.Workspace](t)(workspace.Open(s.storage, s.session))
	s.shop = must[workspace.ProjectID](t)(s.CreateProject("店"))

	s.access = access.New(s.storage, 5*time.Second, func(int) {})
	s.use(s.Workspace, codex)
	client := agentsocket.Client{Folder: path, Timeout: 5 * time.Second, Reply: 10 * time.Second, Launch: func() error {
		go func() {
			t.Log(agentsocket.Serve(path, s.identify, s.do))
		}()
		return nil
	}}
	ours, theirs := mcp.NewInMemoryTransports()
	go mcpserver.Run(t.Context(), ours, client.Call)
	s.tools = must[*mcp.ClientSession](t)(mcp.NewClient(&mcp.Implementation{Name: "test", Version: "0"}, nil).Connect(t.Context(), theirs, nil))
	t.Cleanup(func() { s.tools.Close() })
	s.callers = map[string]func(string) string{
		"コマンドライン": func(input string) string {
			response := client.Call(agent.Request{Operation: "document.inspect", Input: json.RawMessage(input)})
			return string(must[[]byte](t)(json.Marshal(response)))
		},
		"MCP": func(input string) string {
			result := must[*mcp.CallToolResult](t)(s.tools.CallTool(t.Context(), &mcp.CallToolParams{Name: "document_inspect", Arguments: json.RawMessage(input)}))
			return result.Content[0].(*mcp.TextContent).Text
		},
	}
	return s
}

func (s *studio) identify(agentsocket.Token) (access.Source, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.source, nil
}

func (s *studio) do(source access.Source, request agent.Request) agent.Response {
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	return app.Do(source, request)
}

func (s *studio) use(files agent.Files, source access.Source) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app, s.source = &agent.App{Files: files, Permissions: s.access}, source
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

func (s *studio) folder(name string) workspace.FolderID {
	s.t.Helper()
	return must[workspace.FolderID](s.t)(s.CreateFolder(s.shop, name))
}

func (s *studio) file(folder workspace.FolderID, name string) document.FileID {
	s.t.Helper()
	id := must[document.FileID](s.t)(s.CreateFile(folder, name))
	s.allow(id, access.Editable)
	return id
}

func (s *studio) allow(id document.FileID, level access.Level) {
	s.t.Helper()
	if err := s.access.Set(access.Permission{Question: access.Question{Source: s.source, File: id}, Level: level}); err != nil {
		s.t.Fatal(err)
	}
}

func (s *studio) open(id document.FileID) {
	s.t.Helper()
	version := must[session.Snapshot](s.t)(s.storage.Load(id))
	must[session.Snapshot](s.t)(s.session.Open(version.Document.Contents(), version.Revision))
	s.session.Show(id)
}

func (s *studio) close(id document.FileID) {
	s.t.Helper()
	must[func()](s.t)(s.session.Close(id))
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
	s.refusesWith(agent.TargetUnresolved, input, reason, "人がアプリでファイルを開いてから")
}

func (s *studio) refusesWith(code agent.Code, input string, reasons ...string) {
	s.t.Helper()
	index, _ := s.List()
	open := s.session.List()
	if code != agent.AccessDenied {
		reasons = append(reasons, `{"fileId": "識別子"}`, `{"path": ["プロジェクト", "フォルダ", "ファイル"]}`, `{"current": true}`)
	}
	for connection, call := range s.callers {
		text := call(input)
		var response agent.Response
		if err := json.Unmarshal([]byte(text), &response); err != nil {
			s.t.Fatal(err)
		}
		unexplained := slices.ContainsFunc(reasons, func(reason string) bool { return !strings.Contains(response.Reason, reason) })
		leaked := slices.ContainsFunc(index.Files, func(file workspace.File) bool { return strings.Contains(text, string(file.ID)) })
		if response.Error != code || response.Executed == nil || *response.Executed || unexplained || leaked {
			s.t.Errorf("%s で %s を指定した応答 = %s, want %s、未実行、%q をすべて含む理由、ファイルの識別子なし", connection, input, text, code, reasons)
		}
	}
	if now, _ := s.List(); !reflect.DeepEqual(now, index) || !reflect.DeepEqual(s.session.List(), open) {
		s.t.Errorf("%s を断った後に、一覧か開いているファイルが変わった", input)
	}
}

func byID(id document.FileID) string { return fmt.Sprintf(`{"fileId":%q}`, id) }

const current = `{"current":true}`

func TestThreeWaysPointToTheSameFile(t *testing.T) {
	s := newStudio(t)
	member := s.folder("会員")
	signup := s.folder("登録")
	slash := s.folder("会員/登録")
	twin := s.folder("会員")
	for _, c := range []struct {
		id   document.FileID
		path string
	}{
		{s.file(member, "画面"), `{"path":["店","会員","画面"]}`},
		{s.file(signup, "画面"), `{"path":["店","登録","画面"]}`},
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
	from, to := s.folder("会員登録"), s.folder("購入手続き")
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
	first, second := s.folder("会員"), s.folder("会員")
	twins := s.folder("双子")
	s.file(first, "画面")
	s.file(second, "画面")
	s.file(twins, "一覧")
	s.file(twins, "一覧")
	s.finds(`{"path":["店","双子","一枚だけ"]}`, s.file(twins, "一枚だけ"))
	stray := s.file(twins, "置き先なし")
	if err := s.storage.Place(stray, ""); err != nil {
		t.Fatal(err)
	}
	s.refuses(current, "開かれていません")
	s.open(stray)
	s.finds(byID(stray), stray)
	s.refuses(`{"path":["置き先なし"]}`, "見つかりません")
	s.refuses(`{"path":["","置き先なし"]}`, "見つかりません")
	s.refuses(`{"path":[null,"置き先なし"]}`, "見つかりません")
	s.refuses(`{"path":["店","双子","一覧"]}`, "複数あります")
	s.refuses(`{"path":["店","会員","画面"]}`, "複数あります")
	s.refuses(`{"path":["店","双子","ない"]}`, "見つかりません")
	for _, path := range []string{`["一枚だけ"]`, `["店","一枚だけ"]`, `["双子","一枚だけ"]`, `["店","双子","中","一枚だけ"]`, `["店","双子","一枚だけ","余分"]`} {
		s.refuses(`{"path":`+path+`}`, "見つかりません")
	}
	s.refuses(`{"fileId":"NONE"}`, "見つかりません")
}

func TestOnlyExactNamesAreFound(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("home")
	s.finds(`{"path":["店","home","menu"]}`, s.file(folder, "menu"))
	for _, path := range []string{`["店","home","Menu"]`, `["店","Home","menu"]`, `["店","home"," menu"]`, `["店","home ","menu"]`} {
		s.refuses(`{"path":`+path+`}`, "見つかりません")
	}
	s.finds(`{"path":["店","home","Menu"]}`, s.file(folder, "Menu"))
	s.finds(`{"path":["店","home"," menu"]}`, s.file(folder, " menu"))
}

func TestUnreadableListIsExplained(t *testing.T) {
	s := newStudio(t)
	id := s.file(s.folder("会員"), "画面")
	s.storage.Close()
	_, err := s.List()
	if err == nil {
		t.Fatal("一覧を読めた")
	}
	s.refuses(byID(id), err.Error())
	s.refuses(`{"path":["店","会員","画面"]}`, err.Error())
}

func TestOnlyOneTargetIsAccepted(t *testing.T) {
	s := newStudio(t)
	folder := s.folder("会員")
	a, b := s.file(folder, "A"), s.file(folder, "B")
	s.file(folder, "\ufffd")
	s.open(a)
	schemas := map[string]*jsonschema.Resolved{}
	for _, tool := range must[*mcp.ListToolsResult](t)(s.tools.ListTools(t.Context(), nil)).Tools {
		var schema jsonschema.Schema
		if err := json.Unmarshal(must[[]byte](t)(json.Marshal(tool.InputSchema)), &schema); err != nil {
			t.Fatal(err)
		}
		schemas[tool.Name] = must[*jsonschema.Resolved](t)(schema.Resolve(nil))
	}
	allows := func(tool, input string, want bool) {
		t.Helper()
		var value any
		if err := json.Unmarshal([]byte(input), &value); err != nil {
			t.Fatal(err)
		}
		if err := schemas[tool].Validate(value); (err == nil) != want {
			t.Errorf("%s の入力の形が %s を認める = %v (%v), want %v", tool, input, err == nil, err, want)
		}
	}
	allows("app_status", `{}`, true)
	allows("app_status", current, false)
	for _, input := range []string{byID(a), `{"path":["店","会員","A"]}`, current} {
		s.finds(input, a)
		allows("document_inspect", input, true)
	}
	for _, c := range []struct{ input, reason string }{
		{`{"current":true,"file_id":"` + string(b) + `"}`, "file_id"},
		{`{"FILEID":"` + string(b) + `"}`, "FILEID"},
		{`{"current":true,"fileId":""}`, "2 個"},
		{`{"current":true,"path":[]}`, "2 個"},
		{`{"current":true,"path":null}`, "2 個"},
		{`{"current":false,"fileId":"` + string(b) + `"}`, "2 個"},
		{`{"current":true,"fileId":"` + string(a) + `"}`, "2 個"},
		{`{"path":"店/会員/A"}`, "path"},
		{`{"fileId":""}`, "ありません"},
		{`{"path":[]}`, "ありません"},
		{`{"current":false}`, "ありません"},
		{`{}`, "ありません"},
		{`null`, "ありません"},
	} {
		s.refusesWith(agent.InvalidOperation, c.input, c.reason)
		allows("document_inspect", c.input, false)
	}
	for _, path := range []string{`["A"]`, `["会員","A"]`, `["店","会員","中","A"]`} {
		allows("document_inspect", `{"path":`+path+`}`, false)
	}
	s.refusesWith(agent.InvalidOperation, `{"fileId":"`+string(a)+`","fileId":"`+string(b)+`"}`, "fileId")
	for _, broken := range []string{`\ud800`, "\xff"} {
		s.refusesWith(agent.InvalidOperation, `{"path":["店","会員","`+broken+`"]}`, "読めません")
	}
}

type changing struct {
	agent.Files
	change func()
}

func (c changing) CurrentFile() (document.FileID, error) {
	defer c.change()
	return c.Files.CurrentFile()
}

func (c changing) FileAt(path []string) (document.FileID, error) {
	defer c.change()
	return c.Files.FileAt(path)
}

func TestTargetIsDecidedOnce(t *testing.T) {
	s := newStudio(t)
	from, to := s.folder("会員"), s.folder("購入")
	for connection, call := range s.callers {
		before, after := s.file(from, connection), s.file(from, "次")
		s.open(before)
		next := must[session.Snapshot](t)(s.storage.Load(after))
		for _, c := range []struct {
			input  string
			change func() error
		}{
			{current, func() error {
				_, opening := s.session.Open(next.Document.Contents(), next.Revision)
				_, closing := s.session.Close(before)
				s.session.Show(after)
				return errors.Join(opening, closing)
			}},
			{fmt.Sprintf(`{"path":["店","会員",%q]}`, connection), func() error {
				moving := s.MoveFile(before, to)
				_, creating := s.CreateFile(from, connection)
				return errors.Join(moving, creating)
			}},
		} {
			changed := errors.New("対象を決めていない")
			s.use(changing{s.Workspace, sync.OnceFunc(func() { changed = c.change() })}, codex)
			got := call(c.input)
			if changed != nil {
				t.Fatal(changed)
			}
			if got != byID(before) {
				t.Errorf("%s で %s を指定し、対象を決めた直後に変えた応答 = %s, want %s", connection, c.input, got, before)
			}
			s.use(s.Workspace, codex)
		}
		s.finds(byID(before), before)
		s.finds(current, after)
		s.close(after)
	}
}
