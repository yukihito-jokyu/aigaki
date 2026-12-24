package agentsocket

import (
	"encoding/json"
	"net"
	"os"
	"path/filepath"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/designfile"
)

const socket = "app.sock"

func Serve(folder string, do func(agent.Request) agent.Response) error {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	path := filepath.Join(folder, socket)
	if err := designfile.RemoveSocket(path); err != nil {
		return err
	}
	listener, err := net.Listen("unix", path)
	if err != nil {
		return err
	}
	defer listener.Close()
	if err := os.Chmod(path, 0o600); err != nil {
		return err
	}
	for {
		connection, err := listener.Accept()
		if err != nil {
			return err
		}
		go answer(connection, do)
	}
}

func answer(connection net.Conn, do func(agent.Request) agent.Response) {
	defer connection.Close()
	var request agent.Request
	if json.NewDecoder(connection).Decode(&request) == nil {
		json.NewEncoder(connection).Encode(do(request))
	}
}
