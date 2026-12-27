package agentsocket_test

import (
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/usecase/access"
)

const codex, claude access.Source = "2DC432GLL2/codex", "Q6L2SF6YDW/com.anthropic.claude-code"

var status = agent.Request{Operation: "app.status"}

func shortFolder(t *testing.T) string {
	t.Helper()
	folder, err := os.MkdirTemp("/tmp", "aigaki")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(folder) })
	return filepath.Join(folder, "data")
}

func identified(agentsocket.Token) (access.Source, error) { return codex, nil }

func serve(t *testing.T, folder string) {
	go func() { t.Log(agentsocket.Serve(folder, identified, new(agent.App).Do)) }()
}

func TestConcurrentRequestsLaunchTheAppOnce(t *testing.T) {
	folder := shortFolder(t)
	var launches atomic.Int32
	client := agentsocket.Client{Folder: folder, Timeout: 5 * time.Second, Reply: 5 * time.Second, Launch: func() error {
		launches.Add(1)
		time.AfterFunc(200*time.Millisecond, func() { serve(t, folder) })
		return nil
	}}
	var counts []int64
	var mu sync.Mutex
	var calls sync.WaitGroup
	for range 10 {
		calls.Go(func() {
			response := client.Call(status)
			mu.Lock()
			defer mu.Unlock()
			if response.Status == nil {
				t.Errorf("応答 = %+v", response)
				return
			}
			counts = append(counts, response.Count)
		})
	}
	calls.Wait()
	if got := launches.Load(); got != 1 {
		t.Errorf("起動の回数 = %d, want 1", got)
	}
	slices.Sort(counts)
	if want := []int64{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}; !slices.Equal(counts, want) {
		t.Errorf("実行の番号 = %v, want %v", counts, want)
	}
}

func TestLaunchedAppCanLockTheFolder(t *testing.T) {
	folder := shortFolder(t)
	client := agentsocket.Client{Folder: folder, Timeout: time.Second, Reply: 5 * time.Second, Launch: func() error {
		opened, err := os.Open(folder)
		if err != nil {
			return err
		}
		defer opened.Close()
		if err := syscall.Flock(int(opened.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
			return err
		}
		serve(t, folder)
		return nil
	}}
	if response := client.Call(status); response.Status == nil {
		t.Errorf("応答 = %+v", response)
	}
}

func TestSocketLeftByAStoppedAppIsReplaced(t *testing.T) {
	folder := shortFolder(t)
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	left, err := net.ListenUnix("unix", &net.UnixAddr{Name: filepath.Join(folder, "app.sock"), Net: "unix"})
	if err != nil {
		t.Fatal(err)
	}
	left.SetUnlinkOnClose(false)
	left.Close()
	client := agentsocket.Client{Folder: folder, Timeout: 2 * time.Second, Reply: 5 * time.Second, Launch: func() error { serve(t, folder); return nil }}
	if response := client.Call(status); response.Status == nil {
		t.Errorf("応答 = %+v", response)
	}
}

func TestServeReturnsWhyItCannotStart(t *testing.T) {
	folder := shortFolder(t)
	path := filepath.Join(folder, "app.sock")
	if err := errors.Join(os.Mkdir(folder, 0o700), os.WriteFile(path, []byte("中身"), 0o600)); err != nil {
		t.Fatal(err)
	}
	if err := agentsocket.Serve(folder, identified, new(agent.App).Do); !errors.Is(err, syscall.EADDRINUSE) {
		t.Errorf("同じ名前のファイルがあるときの失敗 = %v", err)
	}
	if content, err := os.ReadFile(path); err != nil || string(content) != "中身" {
		t.Errorf("元からあったファイル = %q, %v", content, err)
	}
}

func TestOnlyTheOwnerCanConnect(t *testing.T) {
	for _, appFirst := range []bool{false, true} {
		folder := shortFolder(t)
		start := func() error { serve(t, folder); return nil }
		if appFirst {
			start()
			for _, err := os.Stat(folder); err != nil; _, err = os.Stat(folder) {
				time.Sleep(time.Millisecond)
			}
			start = func() error { return nil }
		}
		client := agentsocket.Client{Folder: folder, Timeout: 2 * time.Second, Reply: 5 * time.Second, Launch: start}
		if response := client.Call(status); response.Status == nil {
			t.Fatalf("応答 = %+v", response)
		}
		for name, want := range map[string]os.FileMode{"": 0o700, "app.sock": 0o600} {
			info, err := os.Stat(filepath.Join(folder, name))
			if err != nil {
				t.Fatal(err)
			}
			if got := info.Mode().Perm(); got != want {
				t.Errorf("アプリが先 = %v: 保存先の「%s」の権限 = %o, want %o", appFirst, name, got, want)
			}
		}
	}
}

func TestFailuresBeforeSendingAreNotExecuted(t *testing.T) {
	blocked := func(t *testing.T, folder string) {
		serve(t, folder)
		client := agentsocket.Client{Folder: folder, Timeout: 2 * time.Second, Reply: 5 * time.Second, Launch: func() error { return nil }}
		if response := client.Call(status); response.Status == nil {
			t.Fatalf("応答 = %+v", response)
		}
		if err := os.Chmod(filepath.Join(folder, "app.sock"), 0); err != nil {
			t.Fatal(err)
		}
	}
	beingLaunched := func(t *testing.T, folder string) {
		if err := os.Mkdir(folder, 0o700); err != nil {
			t.Fatal(err)
		}
		lock, err := os.Create(filepath.Join(folder, "launch.lock"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { lock.Close() })
		if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX); err != nil {
			t.Fatal(err)
		}
	}
	parentIsReadOnly := func(t *testing.T, folder string) {
		if err := os.Chmod(filepath.Dir(folder), 0o500); err != nil {
			t.Fatal(err)
		}
	}
	isReadOnly := func(t *testing.T, folder string) {
		if err := os.Mkdir(folder, 0o500); err != nil {
			t.Fatal(err)
		}
	}
	stopsAtOnce := func() error { return nil }
	for _, c := range []struct {
		name     string
		request  agent.Request
		prepare  func(t *testing.T, folder string)
		launch   func() error
		code     agent.Code
		reason   string
		launches int32
	}{
		{"アプリがない", status, nil, func() error { return agentsocket.Open("/none/aigaki.app") }, agent.AppStartFailed, "/none/aigaki.app", 1},
		{"起動してすぐに終わる", status, nil, stopsAtOnce, agent.AppStartFailed, "300ms", 1},
		{"ほかの補助プログラムの起動が終わらない", status, beingLaunched, stopsAtOnce, agent.AppStartFailed, "300ms", 0},
		{"保存先を作れない", status, parentIsReadOnly, stopsAtOnce, agent.AppStartFailed, "mkdir", 0},
		{"起動の順番のロックを作れない", status, isReadOnly, stopsAtOnce, agent.AppStartFailed, "launch.lock", 0},
		{"ソケットにつなぐ権限がない", status, blocked, stopsAtOnce, agent.ConnectBlocked, "permission denied", 0},
		{"一覧にない操作", agent.Request{Operation: "document.none"}, nil, stopsAtOnce, agent.InvalidOperation, "app.status", 0},
		{"ファイルを指定しない", agent.Request{Operation: "document.inspect"}, nil, stopsAtOnce, agent.InvalidOperation, "ありません", 0},
		{"2 通りで指定する", agent.Request{Operation: "document.inspect", Input: json.RawMessage(`{"fileId":"A","current":true}`)}, nil, stopsAtOnce, agent.InvalidOperation, "2 個", 0},
		{"階層の名前を 1 つの文字列で書く", agent.Request{Operation: "document.inspect", Input: json.RawMessage(`{"path":"店/会員/画面"}`)}, nil, stopsAtOnce, agent.InvalidOperation, "path", 0},
		{"入力が JSON でない", agent.Request{Operation: "app.status", Input: json.RawMessage(`店`)}, nil, stopsAtOnce, agent.InvalidOperation, "入力", 0},
		{"入力の要らない操作に入力を書く", agent.Request{Operation: "app.status", Input: json.RawMessage(`{"current":true}`)}, nil, stopsAtOnce, agent.InvalidOperation, "入力", 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			folder := shortFolder(t)
			if c.prepare != nil {
				c.prepare(t, folder)
			}
			var launches atomic.Int32
			client := agentsocket.Client{Folder: folder, Timeout: 300 * time.Millisecond, Reply: 5 * time.Second, Launch: func() error {
				launches.Add(1)
				return c.launch()
			}}
			response := client.Call(c.request)
			text, err := json.Marshal(response)
			if err != nil {
				t.Fatal(err)
			}
			if response.Error != c.code || response.Executed == nil || *response.Executed || !strings.Contains(response.Reason, c.reason) {
				t.Errorf("応答 = %s, want %s、未実行、「%s」を含む理由", text, c.code, c.reason)
			}
			for _, guide := range []string{"人がアプリを開いてから", "Codex のコマンドラインからは、既定の設定では、アプリを開いてもつながりません。代わりに MCP でつないでください。"} {
				if got, want := strings.Contains(response.Reason, guide), c.code != agent.InvalidOperation; got != want {
					t.Errorf("応答 = %s, 「%s」を含む = %v, want %v", text, guide, got, want)
				}
			}
			if got := launches.Load(); got != c.launches {
				t.Errorf("起動の回数 = %d, want %d", got, c.launches)
			}
		})
	}
}

func fakeApp(t *testing.T, answer func(net.Conn)) (folder string) {
	t.Helper()
	folder = shortFolder(t)
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("unix", filepath.Join(folder, "app.sock"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			connection, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer connection.Close()
				answer(connection)
			}()
		}
	}()
	return folder
}

func TestRequestIsNotResentAfterTheConnectionIsLost(t *testing.T) {
	stuck := make(chan struct{})
	t.Cleanup(func() { close(stuck) })
	for name, after := range map[string]func(){"切れる": func() {}, "固まる": func() { <-stuck }} {
		var received atomic.Int32
		folder := fakeApp(t, func(connection net.Conn) {
			connection.Write([]byte(`{"value":"v"}`))
			var request struct{ Value, Operation string }
			if json.NewDecoder(connection).Decode(&request) == nil && request.Value == "v" && request.Operation == status.Operation {
				received.Add(1)
			}
			after()
		})
		client := agentsocket.Client{Folder: folder, Timeout: time.Second, Reply: 200 * time.Millisecond, Launch: func() error { return errors.New("起動しない") }}
		started := time.Now()
		response := client.Call(status)
		if response.Error != agent.ResultUnknown || response.Executed != nil {
			t.Errorf("依頼を送った後にアプリが%s応答 = %+v, want 結果が分からない", name, response)
		}
		if waited := time.Since(started); waited > 3*time.Second {
			t.Errorf("依頼を送った後にアプリが%sとき、%s 待った", name, waited)
		}
		if got := received.Load(); got != 1 {
			t.Errorf("届いた依頼 = %d 件, want 1", got)
		}
	}
}

func TestLostGreetingIsNotExecuted(t *testing.T) {
	client := agentsocket.Client{Folder: fakeApp(t, func(net.Conn) {}), Timeout: time.Second, Reply: 5 * time.Second, Launch: func() error { return errors.New("起動しない") }}
	response := client.Call(status)
	if response.Error != agent.ConnectBlocked || response.Executed == nil || *response.Executed || !strings.Contains(response.Reason, "依頼を送る前") {
		t.Errorf("使い捨ての値の前に切れた応答 = %+v", response)
	}
}
