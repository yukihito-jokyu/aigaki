package agentsocket

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"time"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/access"
)

const (
	socket        = "app.sock"
	identifyLimit = 3 * time.Second
	howToIdentify = "Codex か Claude Code から、アプリに同梱した designctl を、コマンドラインか MCP で直接動かしてください。人のターミナルや、ほかのプログラムからは使えません。"
)

var (
	errIdentifyLimit = errors.New("接続元の確認が 3 秒で終わりませんでした")
	errChanged       = errors.New("接続元を確かめた後に、相手が変わりました")
)

type greeting struct {
	Value string `json:"value,omitempty"`
	agent.Response
}

type valued struct {
	Value string `json:"value"`
	agent.Request
}

func Serve(folder string, identify func(Token) (access.Source, error), do func(access.Source, agent.Request) agent.Response) error {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	path := filepath.Join(folder, socket)
	if err := designfile.RemoveSocket(path); err != nil {
		return err
	}
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		return err
	}
	defer listener.Close()
	if err := os.Chmod(path, 0o600); err != nil {
		return err
	}
	for {
		connection, err := listener.AcceptUnix()
		if err != nil {
			return err
		}
		go answer(connection, identify, do)
	}
}

func answer(connection *net.UnixConn, identify func(Token) (access.Source, error), do func(access.Source, agent.Request) agent.Response) {
	defer connection.Close()
	out := json.NewEncoder(connection)
	token, err := peer(connection)
	var source access.Source
	if err == nil {
		source, err = inTime(token, identify)
	}
	if err != nil {
		out.Encode(greeting{Response: rejected(err)})
		return
	}
	value := rand.Text()
	out.Encode(greeting{Value: value})
	var request valued
	if json.NewDecoder(connection).Decode(&request) != nil {
		return
	}
	if now, err := peer(connection); err != nil || now != token || request.Value != value {
		out.Encode(rejected(errChanged))
		return
	}
	out.Encode(do(source, request.Request))
}

func inTime(token Token, identify func(Token) (access.Source, error)) (access.Source, error) {
	type result struct {
		source access.Source
		err    error
	}
	done := make(chan result, 1)
	go func() {
		source, err := identify(token)
		done <- result{source, err}
	}()
	select {
	case r := <-done:
		return r.source, r.err
	case <-time.After(identifyLimit):
		return "", errIdentifyLimit
	}
}

func rejected(reason error) agent.Response {
	return agent.NotExecuted(agent.SourceRejected, reason.Error()+"。\n"+howToIdentify)
}
