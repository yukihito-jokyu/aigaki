package agentsocket

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

	"aigaki/internal/adapter/agent"
)

const howToStart = "アプリが動いていなければ、人がアプリを開いてから、もう一度依頼してください。Codex のコマンドラインからは、既定の設定では、アプリを開いてもつながりません。代わりに MCP でつないでください。"

type Client struct {
	Folder  string
	Launch  func() error
	Timeout time.Duration
	Reply   time.Duration
}

func (c Client) Call(request agent.Request) agent.Response {
	if _, _, err := agent.Find(request); err != nil {
		return agent.NotExecuted(agent.InvalidOperation, err.Error())
	}
	connection, code, err := c.connect()
	if err != nil {
		return agent.NotExecuted(code, err.Error()+"\n"+howToStart)
	}
	defer connection.Close()
	connection.SetDeadline(time.Now().Add(c.Reply))
	in := json.NewDecoder(connection)
	var app greeting
	if err := in.Decode(&app); err != nil {
		return agent.NotExecuted(agent.ConnectBlocked, fmt.Sprintf("依頼を送る前に、アプリの応答を受け取れませんでした: %v\n%s", err, howToStart))
	}
	if app.Value == "" {
		return app.Response
	}
	var response agent.Response
	err = json.NewEncoder(connection).Encode(valued{app.Value, request})
	if err == nil {
		err = in.Decode(&response)
	}
	if err != nil {
		return agent.Response{Error: agent.ResultUnknown, Reason: fmt.Sprintf("依頼を送った後に、アプリの応答を受け取れませんでした。実行されたかは分かりません: %v", err)}
	}
	return response
}

type phase int

const (
	waiting phase = iota
	locked
	launched
)

func (c Client) connect() (net.Conn, agent.Code, error) {
	connection, err := c.dial()
	if !absent(err) {
		return connection, agent.ConnectBlocked, err
	}
	if err := os.MkdirAll(c.Folder, 0o700); err != nil {
		return nil, agent.AppStartFailed, err
	}
	lock, err := os.OpenFile(filepath.Join(c.Folder, "launch.lock"), os.O_RDONLY|os.O_CREATE, 0o600)
	if err != nil {
		return nil, agent.AppStartFailed, err
	}
	defer lock.Close()
	now := waiting
	for deadline := time.Now().Add(c.Timeout); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		switch now {
		case waiting:
			if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == nil {
				now = locked
			}
		case locked:
			if err := c.Launch(); err != nil {
				return nil, agent.AppStartFailed, err
			}
			now = launched
		}
		connection, err := c.dial()
		if !absent(err) {
			return connection, agent.ConnectBlocked, err
		}
	}
	return nil, agent.AppStartFailed, fmt.Errorf("%v 待っても、アプリにつながりませんでした", c.Timeout)
}

func (c Client) dial() (net.Conn, error) {
	return net.Dial("unix", filepath.Join(c.Folder, socket))
}

func absent(err error) bool {
	return errors.Is(err, syscall.ENOENT) || errors.Is(err, syscall.ECONNREFUSED)
}

func Open(app string) error {
	output, err := exec.Command("/usr/bin/open", app).CombinedOutput()
	if err != nil {
		return fmt.Errorf("アプリを起動できません: %s%w", output, err)
	}
	return nil
}
