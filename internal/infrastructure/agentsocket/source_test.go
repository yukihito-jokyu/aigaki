package agentsocket_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/usecase/access"
)

const role = "AIGAKI_TEST_ROLE"

func TestMain(m *testing.M) {
	play, found := roles[os.Getenv(role)]
	if !found {
		os.Exit(m.Run())
	}
	if err := play(os.Args[1:]); err != nil {
		os.WriteFile(os.Args[1], []byte(err.Error()), 0o600)
		os.Exit(1)
	}
}

// 試験を Codex や Claude Code から動かしても結果が変わらないように、launchd の子にしてからつなぐ。
var roles = map[string]func(arguments []string) error{
	"detach": func(arguments []string) error {
		command := exec.Command(arguments[1], arguments...)
		command.Env = append(os.Environ(), role+"="+arguments[2])
		command.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
		return command.Start()
	},
	"call": func(arguments []string) error {
		orphaned()
		return call(arguments[0], arguments[3])
	},
	"call after the file is replaced": func(arguments []string) error {
		orphaned()
		if err := os.Rename(arguments[4], arguments[1]); err != nil {
			return err
		}
		return call(arguments[0], arguments[3])
	},
	"parent": func(arguments []string) error {
		orphaned()
		command := exec.Command(arguments[4], arguments[0], arguments[4], "", arguments[3])
		command.Env = append(os.Environ(), role+"=child")
		return command.Run()
	},
	"child": func(arguments []string) error { return call(arguments[0], arguments[3]) },
	"become another program": func(arguments []string) error {
		orphaned()
		connection, err := net.Dial("unix", filepath.Join(arguments[3], "app.sock"))
		if err != nil {
			return err
		}
		var greeting struct{ Value string }
		if err := json.NewDecoder(connection).Decode(&greeting); err != nil {
			return err
		}
		file, err := connection.(*net.UnixConn).File()
		if err != nil {
			return err
		}
		if err := syscall.Dup2(int(file.Fd()), 3); err != nil {
			return err
		}
		os.Setenv(role, "send")
		return syscall.Exec(arguments[1], []string{arguments[1], arguments[0], greeting.Value}, os.Environ())
	},
	"send": func(arguments []string) error {
		connection := os.NewFile(3, "socket")
		if _, err := connection.WriteString(`{"value":"` + arguments[1] + `","operation":"app.status"}`); err != nil {
			return err
		}
		response, err := io.ReadAll(connection)
		return errors.Join(err, finish(arguments[0], response))
	},
}

func orphaned() {
	for os.Getppid() != 1 {
		time.Sleep(time.Millisecond)
	}
}

func call(result, folder string) error {
	client := agentsocket.Client{Folder: folder, Timeout: time.Second, Reply: 10 * time.Second, Launch: func() error { return errors.New("起動しない") }}
	response, err := json.Marshal(client.Call(status))
	return errors.Join(err, finish(result, response))
}

func finish(result string, response []byte) error {
	if err := os.WriteFile(result+".part", response, 0o600); err != nil {
		return err
	}
	return os.Rename(result+".part", result)
}

func program(t *testing.T, path string, signing ...string) string {
	t.Helper()
	content := must[[]byte](t)(os.ReadFile(must[string](t)(os.Executable())))
	if err := os.WriteFile(path, content, 0o700); err != nil {
		t.Fatal(err)
	}
	if output, err := exec.Command("codesign", append([]string{"--force", "--sign", "-"}, append(signing, path)...)...).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, output)
	}
	return path
}

func TestOnlyTheBundledHelperStartedByAProductIsAccepted(t *testing.T) {
	runtime := []string{"--options", "runtime", "--identifier", "designctl"}
	for _, c := range []struct {
		name, role string
		helper     []string
		other      []string
		runs       func(helper, other string) string
		reason     error
	}{
		{"製品の外で動かした補助プログラム", "call", runtime, runtime, func(helper, _ string) string { return helper }, agentsocket.ErrNoProduct},
		{"製品と同じ名前で署名した、偽の親", "parent", runtime, []string{"--options", "runtime", "--identifier", "codex"}, func(_, other string) string { return other }, agentsocket.ErrUnverified},
		{"別の場所にある、同じ中身の補助プログラム", "call", runtime, runtime, func(_, other string) string { return other }, agentsocket.ErrNotHelper},
		{"ライブラリを差し込める署名の補助プログラム", "call", []string{"--identifier", "designctl"}, runtime, func(helper, _ string) string { return helper }, agentsocket.ErrNotHelper},
		{"動かした後に、ファイルを入れ替えた補助プログラム", "call after the file is replaced", runtime, []string{"--options", "runtime", "--identifier", "other"}, func(helper, _ string) string { return helper }, agentsocket.ErrNotHelper},
	} {
		t.Run(c.name, func(t *testing.T) {
			folder := shortFolder(t)
			place := must[string](t)(filepath.EvalSymlinks(filepath.Dir(folder)))
			helper := program(t, filepath.Join(place, "designctl"), c.helper...)
			other := program(t, filepath.Join(place, "other"), c.other...)
			go agentsocket.Serve(folder, agentsocket.Identify(helper), func(access.Source, agent.Request) agent.Response {
				t.Error("処理に渡った")
				return agent.Response{}
			})
			argument := other
			if c.role == "parent" {
				argument = helper
			}
			var response agent.Response
			detached(t, &response, c.runs(helper, other), c.role, folder, argument)
			if response.Error != agent.SourceRejected || !strings.Contains(response.Reason, c.reason.Error()) {
				t.Errorf("応答 = %+v, want 「%v」。偽の親の場合の直し方: 製品と同じ識別子なのに署名を確かめられない親がいたら、先の親を調べずに、その場で断る", response, c.reason)
			}
		})
	}
}

func TestHelperStartedByAProductIsAccepted(t *testing.T) {
	anyDeveloper := func(product access.Product) string { return fmt.Sprintf("identifier %q", product.Identifier) }
	for _, product := range access.Products {
		t.Run(product.Name, func(t *testing.T) {
			folder := shortFolder(t)
			place := must[string](t)(filepath.EvalSymlinks(filepath.Dir(folder)))
			helper := program(t, filepath.Join(place, "designctl"), "--options", "runtime", "--identifier", "designctl")
			parent := program(t, filepath.Join(place, "parent"), "--identifier", product.Identifier)
			go agentsocket.Serve(folder, agentsocket.IdentifyBy(helper, anyDeveloper), func(source access.Source, _ agent.Request) agent.Response {
				return agent.Response{Reason: string(source)}
			})
			var response agent.Response
			detached(t, &response, parent, "parent", folder, helper)
			if response.Reason != string(product.Source()) {
				t.Errorf("応答 = %+v, want 接続元 %s", response, product.Source())
			}
		})
	}
}

func TestSourceIsTheOneThatWasIdentified(t *testing.T) {
	folder := shortFolder(t)
	go agentsocket.Serve(folder, identified, func(access.Source, agent.Request) agent.Response {
		t.Error("処理に渡った")
		return agent.Response{}
	})
	var response agent.Response
	detached(t, &response, must[string](t)(os.Executable()), "become another program", folder, "")
	if response.Error != agent.SourceRejected || !strings.Contains(response.Reason, "相手が変わりました") {
		t.Errorf("確かめた後に別のプログラムになった相手への応答 = %+v", response)
	}

	connection := must[net.Conn](t)(net.Dial("unix", filepath.Join(folder, "app.sock")))
	defer connection.Close()
	if _, err := connection.Write([]byte(`{"value":"","operation":"app.status"}`)); err != nil {
		t.Fatal(err)
	}
	in := json.NewDecoder(connection)
	var greeting struct{ Value string }
	response = agent.Response{}
	if err := errors.Join(in.Decode(&greeting), in.Decode(&response)); err != nil || greeting.Value == "" || response.Error != agent.SourceRejected {
		t.Errorf("使い捨ての値を受け取る前に送った依頼への応答 = %+v, %v", response, err)
	}
}

func detached(t *testing.T, response *agent.Response, runs, role, folder, argument string) {
	t.Helper()
	for _, err := os.Stat(filepath.Join(folder, "app.sock")); err != nil; _, err = os.Stat(filepath.Join(folder, "app.sock")) {
		time.Sleep(time.Millisecond)
	}
	result := filepath.Join(t.TempDir(), "result")
	command := exec.Command(must[string](t)(os.Executable()), result, runs, role, folder, argument)
	command.Env = append(os.Environ(), "AIGAKI_TEST_ROLE=detach")
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, output)
	}
	for end := time.Now().Add(20 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		content, err := os.ReadFile(result)
		if err == nil {
			if err := json.Unmarshal(content, response); err != nil {
				t.Fatalf("%v: %s", err, content)
			}
			return
		}
		if time.Now().After(end) {
			t.Fatal("つないだ相手の結果が届かない")
		}
	}
}
