package internal_test

import (
	"fmt"
	"go/ast"
	"go/types"
	"slices"
	"strings"
	"testing"
)

const (
	agent       = root + "adapter/agent"
	agentsocket = root + "infrastructure/agentsocket"
)

const strictInputFix = `AI が書き間違えた項目を捨て、指定したつもりのファイルとは別のファイルを返す間違いが起きたので、依頼の入力は、知らない項目を断る internal/adapter/agent/agent.go の read だけで読む。直し方:
- json.Unmarshal(input, &target) は、read(input, &target) に変える。read は json.RejectUnknownMembers(true) を付けて読む。
- 操作の入力は、(Operation).target の中で読む。操作の配列のように、入れ子の中身を後から読むときも read を呼ぶ。
- 操作の種類を先に見るなら、read で map[string]jsontext.Value に読んで種類を取り出し、同じ中身を、その種類の構造体に read で読み直す。項目を 1 つずつ ReadToken で読まない。
- 依頼の入力ではない JSON を読むなら、読む関数を internal/strict_input_test.go の readers に足す。`

var (
	decoders = []string{
		"encoding/json.Unmarshal", "encoding/json.NewDecoder",
		"encoding/json/v2.Unmarshal", "encoding/json/v2.UnmarshalRead", "encoding/json/v2.UnmarshalDecode", "encoding/json/jsontext.NewDecoder",
		"(*encoding/json.Decoder).Decode", "(*encoding/json/jsontext.Decoder).ReadToken",
	}
	readers = []string{
		agent + ".read",
		agentsocket + ".answer",
		"(" + agentsocket + ".Client).Call",
	}
)

func TestInputIsReadOnlyStrictly(t *testing.T) {
	if problems := findLooseInput(t, ".."); problems != "" {
		t.Error(problems)
	}
}

func TestLooseInputIsFound(t *testing.T) {
	problems := findLooseInput(t, module(t, map[string]string{
		"cmd/app/main.go": "package main\n\nfunc main() {}\n",
		"internal/adapter/agent/agent.go": `package agent

import (
	"encoding/json"
	"encoding/json/jsontext"
	strict "encoding/json/v2"
	"io"
)

type Operation struct{}

type Target struct{ Current bool }

func (o Operation) target(input json.RawMessage) (target Target, err error) {
	return target, json.Unmarshal(input, &target)
}

func read(input jsontext.Value, into any) error {
	return strict.Unmarshal(input, into, strict.RejectUnknownMembers(true))
}

func edits(input jsontext.Value, into any) error { return strict.Unmarshal(input, into) }

func stream(input io.Reader, into any) error { return strict.UnmarshalRead(input, into) }

func (t *Target) UnmarshalJSONFrom(input *jsontext.Decoder) error { return strict.UnmarshalDecode(input, &t.Current) }

func tokens(input io.Reader) { jsontext.NewDecoder(input) }

func (o *Operation) UnmarshalJSONFrom(input *jsontext.Decoder) error {
	_, err := input.ReadToken()
	return err
}

func passed(input *json.Decoder) error { return input.Decode(new(Target)) }

var decode = json.NewDecoder
`,
		"internal/infrastructure/agentsocket/server.go": "package agentsocket\n\nimport \"encoding/json\"\n\nfunc answer() { json.NewDecoder(nil) }\n",
		"internal/infrastructure/designfile/read.go":    "package designfile\n\nimport \"encoding/json\"\n\nvar f = json.Unmarshal\n",
	}))
	for _, want := range []string{
		"/agent/agent.go:15:22: (" + agent + ".Operation).target が、encoding/json.Unmarshal で",
		agent + ".edits が、encoding/json/v2.Unmarshal で",
		agent + ".stream が、encoding/json/v2.UnmarshalRead で",
		"(*" + agent + ".Target).UnmarshalJSONFrom が、encoding/json/v2.UnmarshalDecode で",
		agent + ".tokens が、encoding/json/jsontext.NewDecoder で",
		"(*" + agent + ".Operation).UnmarshalJSONFrom が、(*encoding/json/jsontext.Decoder).ReadToken で",
		agent + ".passed が、(*encoding/json.Decoder).Decode で",
		"関数の外 が、encoding/json.NewDecoder で",
		"readers にある (" + agentsocket + ".Client).Call は、JSON を読んでいない",
		"read(input, &target) に変える",
	} {
		if !strings.Contains(problems, want) {
			t.Errorf("依頼の入力の読み方を調べた結果に「%s」がない", want)
		}
	}
	for _, function := range []string{agent + ".read が", agentsocket + ".answer が", "/designfile/read.go"} {
		if strings.Contains(problems, function) {
			t.Errorf("JSON を読んでよい「%s」まで止めた", function)
		}
	}
	if t.Failed() {
		t.Log(problems)
	}
}

func findLooseInput(t *testing.T, dir string) string {
	t.Helper()
	var problems []string
	report := func(problem string) {
		if !slices.Contains(problems, problem) {
			problems = append(problems, problem)
		}
	}
	for _, build := range builds {
		used := map[string]bool{}
		for _, s := range load(t, dir, build.flags) {
			if s.pkg == designfile {
				continue
			}
			for _, file := range s.files {
				for _, declaration := range file.Decls {
					function := "関数の外"
					if f, ok := declaration.(*ast.FuncDecl); ok {
						function = s.info.Defs[f.Name].(*types.Func).FullName()
					}
					ast.Inspect(declaration, func(n ast.Node) bool {
						id, ok := n.(*ast.Ident)
						if !ok {
							return true
						}
						if f, ok := s.info.Uses[id].(*types.Func); ok && slices.Contains(decoders, f.FullName()) {
							used[function] = true
							if !slices.Contains(readers, function) {
								report(fmt.Sprintf("%s: %s が、%s で JSON を読んでいる", s.at(id), function, f.FullName()))
							}
						}
						return true
					})
				}
			}
		}
		for _, function := range readers {
			if !used[function] {
				report(fmt.Sprintf("readers にある %s は、JSON を読んでいない。名前を変えたなら readers も変え、読むのをやめたなら readers から消す", function))
			}
		}
	}
	if len(problems) == 0 {
		return ""
	}
	return strings.Join(append(problems, strictInputFix), "\n")
}
