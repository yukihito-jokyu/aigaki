package agent_test

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"aigaki/internal/adapter/agent"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/access"
)

const source access.Source = "2DC432GLL2/codex"

func TestUnknownOperationIsRefusedByTheApp(t *testing.T) {
	var app agent.App
	if response := app.Do(source, agent.Request{Operation: "document.none"}); response.Error != agent.InvalidOperation || *response.Executed || response.Status != nil {
		t.Errorf("応答 = %+v", response)
	}
}

type found struct{ agent.Files }

func (found) FindFile(id document.FileID) (document.FileID, error) { return id, nil }

type answer struct {
	level access.Level
	err   error
}

func (a answer) Check(from access.Source, file document.FileID, need access.Level) error {
	if a.err != nil {
		return a.err
	}
	if from != source || file != "a" {
		return errors.New("ほかの組を確かめた")
	}
	if need == access.Editable && a.level != access.Editable {
		return access.ErrReadOnly
	}
	return nil
}

type deleted struct{ agent.Files }

func (deleted) CurrentFile() (document.FileID, error) { return "a", nil }

func (deleted) FindFile(document.FileID) (document.FileID, error) {
	return "", errors.New("見つからない")
}

func TestDeletedFileHasNoQuestion(t *testing.T) {
	app := agent.App{Files: deleted{}, Permissions: answer{err: access.ErrUnanswered}}
	response := app.Do(source, agent.Request{Operation: "document.inspect", Input: []byte(`{"current":true}`)})
	if response.Error != agent.TargetUnresolved || *response.Executed || response.State != "" || response.Reason != "見つからない" {
		t.Errorf("待つ間に削除したファイルの応答 = %+v", response)
	}
}

func TestOnlyAllowedRequestsAreExecuted(t *testing.T) {
	executed := false
	defer agent.AddChange(func(*agent.App, document.FileID) agent.Response {
		executed = true
		return agent.Response{}
	})()
	for _, c := range []struct {
		name      string
		operation string
		answer    answer
		executed  bool
		want      string
		reasons   []string
	}{
		{"編集可の変更", "test.change", answer{level: access.Editable}, true, `{}`, nil},
		{"閲覧のみの変更", "test.change", answer{level: access.ReadOnly}, false, `"error":"ACCESS_DENIED","executed":false`, []string{"閲覧のみ", "中止"}},
		{"閲覧のみの取得", "document.inspect", answer{level: access.ReadOnly}, false, `{"fileId":"a"}`, nil},
		{"許可しないファイル", "test.change", answer{err: access.ErrDenied}, false, `"error":"ACCESS_DENIED","executed":false`, []string{"許可していません", "中止"}},
		{"まだ許可していないファイル", "test.change", answer{err: access.ErrUnanswered}, false, `"state":"awaiting_permission","done":false`, []string{"右上", "通知のボタン", "同じ依頼をもう一度"}},
		{"許可を読めない", "test.change", answer{err: errors.New("壊れた索引")}, false, `"error":"ACCESS_DENIED","executed":false`, []string{"壊れた索引"}},
	} {
		executed = false
		app := agent.App{Files: found{}, Permissions: c.answer}
		text, err := json.Marshal(app.Do(source, agent.Request{Operation: c.operation, Input: []byte(`{"fileId":"a"}`)}))
		if err != nil {
			t.Fatal(err)
		}
		if executed != c.executed || !strings.Contains(string(text), c.want) {
			t.Errorf("%s = %s, 実行した = %v, want %s, %v", c.name, text, executed, c.want, c.executed)
		}
		for _, reason := range c.reasons {
			if !strings.Contains(string(text), reason) {
				t.Errorf("%s = %s, 「%s」がない", c.name, text, reason)
			}
		}
	}
}
