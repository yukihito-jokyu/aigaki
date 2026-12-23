package agent

import (
	"fmt"
	"os"
	"strings"
	"sync/atomic"
)

type Code string

const (
	AppStartFailed   Code = "APP_START_FAILED"
	ConnectBlocked   Code = "CONNECT_BLOCKED"
	InvalidOperation Code = "INVALID_OPERATION"
	ResultUnknown    Code = "RESULT_UNKNOWN"
)

type Request struct {
	Operation string `json:"operation"`
}

type Response struct {
	Error    Code   `json:"error,omitempty"`
	Executed *bool  `json:"executed,omitempty"`
	Reason   string `json:"reason,omitempty"`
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
	run               func(*App) Response
}

var Operations = []Operation{
	{"app.status", "aigaki が動いているかを確かめる。動いていなければ起動する。アプリのプロセスの番号（pid）と、アプリが起動してから何回目の確認か（count）を返す。", (*App).status},
}

func Find(name string) (Operation, error) {
	var names []string
	for _, operation := range Operations {
		if operation.Name == name {
			return operation, nil
		}
		names = append(names, operation.Name)
	}
	return Operation{}, fmt.Errorf("操作「%s」はありません。使える操作は %s です", name, strings.Join(names, "、"))
}

type App struct {
	checks atomic.Int64
}

func (a *App) Do(request Request) Response {
	operation, err := Find(request.Operation)
	if err != nil {
		return NotExecuted(InvalidOperation, err.Error())
	}
	return operation.run(a)
}

func (a *App) status() Response {
	return Response{Status: &Status{PID: os.Getpid(), Count: a.checks.Add(1)}}
}
