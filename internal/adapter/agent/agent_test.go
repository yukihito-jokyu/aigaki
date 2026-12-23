package agent_test

import (
	"testing"

	"aigaki/internal/adapter/agent"
)

func TestUnknownOperationIsRefusedByTheApp(t *testing.T) {
	var app agent.App
	if response := app.Do(agent.Request{Operation: "document.none"}); response.Error != agent.InvalidOperation || *response.Executed || response.Status != nil {
		t.Errorf("応答 = %+v", response)
	}
}
