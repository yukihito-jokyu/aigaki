package agent

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync/atomic"

	"aigaki/internal/domain/document"
)

type Code string

const (
	AppStartFailed   Code = "APP_START_FAILED"
	ConnectBlocked   Code = "CONNECT_BLOCKED"
	InvalidOperation Code = "INVALID_OPERATION"
	ResultUnknown    Code = "RESULT_UNKNOWN"
	TargetUnresolved Code = "TARGET_UNRESOLVED"
)

const (
	howToPoint = `ファイルは、{"fileId": "識別子"}、{"path": ["プロジェクト", "フォルダ", "ファイル"]}、{"current": true} のどれか 1 つで指定してください。path には、上の階層から順に、すべての名前を並べます。`
	askToOpen  = "識別子も階層の名前も分からなければ、人がアプリでファイルを開いてから、current で指定してください。"
)

type Request struct {
	Operation string          `json:"operation"`
	Input     json.RawMessage `json:"input,omitempty"`
}

type Target struct {
	FileID  document.FileID `json:"fileId"`
	Path    []string        `json:"path"`
	Current bool            `json:"current"`
}

type Response struct {
	Error    Code            `json:"error,omitempty"`
	Executed *bool           `json:"executed,omitempty"`
	Reason   string          `json:"reason,omitempty"`
	FileID   document.FileID `json:"fileId,omitempty"`
	*Status
}

type Status struct {
	PID   int   `json:"pid"`
	Count int64 `json:"count"`
}

func NotExecuted(code Code, reason string) Response {
	return Response{Error: code, Executed: new(false), Reason: reason}
}

type Operation struct {
	Name, Description string
	onFile            bool
	run               func(*App, document.FileID) Response
}

var Operations = []Operation{
	{"app.status", "aigaki が動いているかを確かめる。動いていなければ起動する。アプリのプロセスの番号（pid）と、アプリが起動してから何回目の確認か（count）を返す。", false, (*App).status},
	{"document.inspect", "指定したファイルを 1 つに特定し、識別子（fileId）を返す。ファイルは、fileId、path、current のどれか 1 つで指定する。1 つに決まらなければ、何もせずに理由を返す。", true, (*App).inspect},
}

func (o Operation) InputSchema() json.RawMessage {
	if !o.onFile {
		return json.RawMessage(`{"type":"object"}`)
	}
	return json.RawMessage(`{"type":"object","properties":{
		"fileId":{"type":"string","description":"ファイルの識別子"},
		"path":{"type":"array","items":{"type":"string"},"description":"プロジェクト、フォルダ、ファイルの名前を、上の階層から順にすべて並べた配列。フォルダの中のフォルダも、1 つずつ入れる。名前の中の / は、そのまま書く"},
		"current":{"type":"boolean","description":"true なら、アプリで現在開いているファイル"}}}`)
}

func Find(request Request) (Operation, Target, error) {
	var names []string
	for _, operation := range Operations {
		if operation.Name == request.Operation {
			target, err := operation.target(request.Input)
			return operation, target, err
		}
		names = append(names, operation.Name)
	}
	return Operation{}, Target{}, fmt.Errorf("操作「%s」はありません。使える操作は %s です", request.Operation, strings.Join(names, "、"))
}

func (o Operation) target(input json.RawMessage) (target Target, err error) {
	if len(input) > 0 {
		if err := json.Unmarshal(input, &target); err != nil {
			return target, fmt.Errorf("入力の JSON を読めません: %w\n%s", err, howToPoint)
		}
	}
	given := 0
	for _, used := range []bool{target.FileID != "", len(target.Path) > 0, target.Current} {
		if used {
			given++
		}
	}
	if o.onFile && given != 1 {
		return target, fmt.Errorf("ファイルの指定が %d 個あります\n%s", given, howToPoint)
	}
	return target, nil
}

type Files interface {
	FindFile(document.FileID) (document.FileID, error)
	FileAt(path []string) (document.FileID, error)
	CurrentFile() (document.FileID, error)
}

type App struct {
	Files  Files
	checks atomic.Int64
}

func (a *App) Do(request Request) Response {
	operation, target, err := Find(request)
	if err != nil {
		return NotExecuted(InvalidOperation, err.Error())
	}
	var id document.FileID
	if operation.onFile {
		if id, err = a.resolve(target); err != nil {
			return NotExecuted(TargetUnresolved, err.Error()+"\n"+howToPoint+askToOpen)
		}
	}
	return operation.run(a, id)
}

func (a *App) resolve(target Target) (document.FileID, error) {
	switch {
	case target.Current:
		return a.Files.CurrentFile()
	case target.FileID != "":
		return a.Files.FindFile(target.FileID)
	}
	return a.Files.FileAt(target.Path)
}

func (a *App) inspect(id document.FileID) Response {
	return Response{FileID: id}
}

func (a *App) status(document.FileID) Response {
	return Response{Status: &Status{PID: os.Getpid(), Count: a.checks.Add(1)}}
}
