package mcpserver

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"aigaki/internal/adapter/agent"
)

func Run(ctx context.Context, transport mcp.Transport, call func(agent.Request) agent.Response) error {
	server := mcp.NewServer(&mcp.Implementation{Name: "aigaki", Version: "0.0.1"}, nil)
	for _, operation := range agent.Operations {
		tool := &mcp.Tool{
			Name:        strings.ReplaceAll(operation.Name, ".", "_"),
			Description: operation.Description,
			InputSchema: json.RawMessage(`{"type":"object"}`),
		}
		server.AddTool(tool, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			response := call(agent.Request{Operation: operation.Name})
			text, err := json.Marshal(response)
			if err != nil {
				return nil, err
			}
			return &mcp.CallToolResult{
				Content: []mcp.Content{&mcp.TextContent{Text: string(text)}},
				IsError: response.Error != "",
			}, nil
		})
	}
	return server.Run(ctx, transport)
}
