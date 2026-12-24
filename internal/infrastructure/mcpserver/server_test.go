package mcpserver_test

import (
	"slices"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/infrastructure/mcpserver"
)

func TestToolsCallTheSameOperations(t *testing.T) {
	var called []agent.Request
	response := agent.Response{Status: &agent.Status{PID: 7, Count: 1}}
	ours, theirs := mcp.NewInMemoryTransports()
	go mcpserver.Run(t.Context(), ours, func(request agent.Request) agent.Response {
		called = append(called, request)
		return response
	})
	session, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "0"}, nil).Connect(t.Context(), theirs, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	tools, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	if !slices.Equal(names, []string{"app_status", "document_inspect"}) || len(called) != 0 {
		t.Fatalf("道具 = %v、一覧を返す前後の依頼 = %v", names, called)
	}

	for _, c := range []struct {
		response agent.Response
		failed   bool
		text     string
	}{
		{response, false, `{"pid":7,"count":1}`},
		{agent.NotExecuted(agent.AppStartFailed, "理由"), true, `{"error":"APP_START_FAILED","executed":false,"reason":"理由"}`},
	} {
		response = c.response
		result, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: "app_status"})
		if err != nil {
			t.Fatal(err)
		}
		if text := result.Content[0].(*mcp.TextContent).Text; result.IsError != c.failed || text != c.text {
			t.Errorf("失敗 = %v, 応答 = %s, want %v, %s", result.IsError, text, c.failed, c.text)
		}
	}
	if len(called) != 2 || called[0].Operation != "app.status" {
		t.Errorf("届いた依頼 = %v", called)
	}
}
