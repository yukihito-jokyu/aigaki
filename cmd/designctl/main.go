package main

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/mcpserver"
)

func main() {
	folder, err := appfolder.Path()
	if err != nil {
		log.Fatal(err)
	}
	client := agentsocket.Client{Folder: folder, Launch: launch, Timeout: 15 * time.Second, Reply: 40 * time.Second}
	operation, input := "", ""
	if len(os.Args) > 1 {
		operation, input = os.Args[1], strings.Join(os.Args[2:], " ")
	}
	if operation == "mcp" {
		if err := mcpserver.Run(context.Background(), &mcp.StdioTransport{}, client.Call); err != nil {
			log.Fatal(err)
		}
		return
	}
	response := client.Call(agent.Request{Operation: operation, Input: json.RawMessage(input)})
	if err := json.NewEncoder(os.Stdout).Encode(response); err != nil {
		log.Fatal(err)
	}
	if response.Error != "" {
		os.Exit(1)
	}
}

func launch() error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	self, err = filepath.EvalSymlinks(self)
	if err != nil {
		return err
	}
	return agentsocket.Open(filepath.Join(self, "../../.."))
}
