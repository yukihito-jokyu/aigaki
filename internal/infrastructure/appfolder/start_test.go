package appfolder_test

import (
	"archive/zip"
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func TestDataFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("AIGAKI_DATA_FOLDER", "")
	folder, err := appfolder.Path()
	if want := filepath.Join(home, "Library/Application Support/dev.aigaki.app"); err != nil || folder != want {
		t.Errorf("保存先 = %q, %v, want %q", folder, err, want)
	}
	plist, err := os.ReadFile("../../../build/darwin/Info.plist")
	if err != nil || !strings.Contains(string(plist), "<string>"+filepath.Base(folder)+"</string>") {
		t.Errorf("保存先の %q が、Info.plist のアプリ識別子と違う: %v", filepath.Base(folder), err)
	}

	given := t.TempDir()
	t.Setenv("AIGAKI_DATA_FOLDER", given)
	if folder, err := appfolder.Path(); err != nil || folder != given {
		t.Errorf("外から渡した保存先 = %q, %v, want %q", folder, err, given)
	}
}

func TestStartFollowsTheBodies(t *testing.T) {
	const unknown document.FileID = "UNKNOWNAAAAAAAAAAAAAAAAAAA"
	for _, c := range []struct {
		name   string
		change func(t *testing.T, a app)
		want   func(before workspace.File) []workspace.File
	}{
		{"番号と名前が違う", func(t *testing.T, a app) { write(t, a.body(outsideID), design(outsideID, "新しい"), 9) },
			func(f workspace.File) []workspace.File {
				f.Name, f.Revision = "新しい", 9
				return []workspace.File{f}
			}},
		{"番号が同じで名前が違う", func(t *testing.T, a app) { write(t, a.body(outsideID), design(outsideID, "新しい"), 0) },
			func(f workspace.File) []workspace.File { f.Name = "新しい"; return []workspace.File{f} }},
		{"番号が古い", func(t *testing.T, a app) {
			old := bytesOf(t, a.body(outsideID))
			check(t, a.RenameFile(outsideID, "新しい"))
			check(t, os.WriteFile(a.body(outsideID), old, 0o600))
		}, func(f workspace.File) []workspace.File { return []workspace.File{f} }},
		{"本体がない", func(t *testing.T, a app) { check(t, os.Remove(a.body(outsideID))) },
			func(workspace.File) []workspace.File { return nil }},
		{"本体だけがある", func(t *testing.T, a app) { write(t, a.body(unknown), design(unknown, "本体だけ"), 4) },
			func(f workspace.File) []workspace.File {
				return []workspace.File{f, {Body: workspace.Body{ID: unknown, Name: "本体だけ", Revision: 4}, Folder: f.Folder, State: workspace.Present}}
			}},
		{"本体が壊れている", func(t *testing.T, a app) { damage(t, a.body(outsideID), func(b []byte) []byte { return b[:200] }) },
			func(f workspace.File) []workspace.File { return []workspace.File{f} }},
		{"本体のページがなく、開けないが、名前は読める", func(t *testing.T, a app) {
			write(t, a.body(outsideID), design(outsideID, "新しい"), 9)
			damage(t, a.body(outsideID), func(b []byte) []byte { return withoutPages(t, b) })
			if _, err := a.storage.Load(outsideID); err == nil {
				t.Fatal("本体が壊れていない")
			}
		}, func(f workspace.File) []workspace.File {
			f.Name, f.Revision = "新しい", 9
			return []workspace.File{f}
		}},
		{"壊れた本体だけがある", func(t *testing.T, a app) { check(t, os.WriteFile(a.body(unknown), []byte("ZIP ではない"), 0o600)) },
			func(f workspace.File) []workspace.File {
				return []workspace.File{f, {Body: workspace.Body{ID: unknown, Name: string(unknown)}, Folder: f.Folder, State: workspace.Present}}
			}},
		{"本体の中の識別子が、ファイル名と違う", func(t *testing.T, a app) {
			check(t, os.WriteFile(a.body(unknown), bytesOf(t, a.body(outsideID)), 0o600))
		}, func(f workspace.File) []workspace.File {
			return []workspace.File{f, {Body: workspace.Body{ID: unknown, Name: string(unknown)}, Folder: f.Folder, State: workspace.Present}}
		}},
		{"アプリが作った名前でないもの", func(t *testing.T, a app) {
			for _, name := range []string{"メモ.txt", "旅のしおり.aigaki", ".DS_Store"} {
				check(t, os.WriteFile(filepath.Join(a.path, "documents", name), bytesOf(t, a.body(outsideID)), 0o600))
			}
			check(t, os.Mkdir(a.body(unknown), 0o700))
		}, func(f workspace.File) []workspace.File { return []workspace.File{f} }},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := start(t, t.TempDir())
			signup, _ := a.folders(t)
			id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
			want := c.want(a.file(t, id))
			c.change(t, a)
			for _, round := range []string{"1 回目", "2 回目"} {
				a = a.restart(t)
				got := a.list(t).Files
				for i := range got {
					if got[i].SavedAt.IsZero() {
						t.Errorf("%sの起動の後の更新日時がない: %+v", round, got[i])
					}
					got[i].SavedAt = time.Time{}
				}
				for i := range want {
					want[i].SavedAt = time.Time{}
				}
				if len(got)+len(want) > 0 && !reflect.DeepEqual(got, want) {
					t.Errorf("%sの起動の後の一覧\n got %+v\nwant %+v", round, got, want)
				}
			}
		})
	}
}

func withoutPages(t *testing.T, body []byte) []byte {
	t.Helper()
	var to bytes.Buffer
	w := zip.NewWriter(&to)
	for _, f := range must[*zip.Reader](t)(zip.NewReader(bytes.NewReader(body), int64(len(body)))).File {
		if !strings.HasPrefix(f.Name, "pages/") {
			check(t, w.Copy(f))
		}
	}
	check(t, w.Close())
	return to.Bytes()
}

func TestReturnedBodyGoesBackToItsFolder(t *testing.T) {
	a := start(t, t.TempDir())
	_, checkout := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), checkout))
	want := a.file(t, id)
	away := filepath.Join(t.TempDir(), "外した本体")
	check(t, os.Rename(a.body(id), away))
	a = a.restart(t)
	if files := a.list(t).Files; len(files) != 0 {
		t.Errorf("本体がないのに一覧に出た: %+v", files)
	}
	check(t, os.Rename(away, a.body(id)))
	if got := a.restart(t).file(t, id); got != want {
		t.Errorf("戻した本体の一覧 = %+v, want %+v", got, want)
	}
}

func TestLostIndexIsRebuiltFromBodies(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(path string) error
		aside  int
	}{
		{"索引がない", os.Remove, 0},
		{"索引が空", func(path string) error { return os.Truncate(path, 0) }, 0},
		{"索引がデータベースでない", func(path string) error {
			return os.WriteFile(path, []byte(strings.Repeat("壊れた索引", 1000)), 0o600)
		}, 1},
		{"索引の途中が壊れている", func(path string) error {
			content, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			for i := 4096; i < len(content); i++ {
				content[i] ^= 0x5a
			}
			return os.WriteFile(path, content, 0o600)
		}, 1},
		{"索引が途中で切れている", func(path string) error { return os.Truncate(path, 4096) }, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := start(t, t.TempDir())
			signup, _ := a.folders(t)
			id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
			want := a.file(t, id)
			want.Folder = ""
			check(t, a.storage.Close())
			catalog := filepath.Join(a.path, "catalog.sqlite")
			check(t, c.change(catalog))
			broken, _ := os.ReadFile(catalog)

			a = start(t, a.path)
			index := a.list(t)
			if len(index.Files) != 1 || index.Files[0] != want {
				t.Errorf("作り直した一覧 = %+v, want %+v", index.Files, want)
			}
			if len(index.Projects)+len(index.Folders) != 0 {
				t.Errorf("本体にないはずのプロジェクトかフォルダがある: %+v", index)
			}
			holds(t, a.body(id), design(id, "旅のしおり"))
			aside := must[[]string](t)(filepath.Glob(catalog + ".broken-*"))
			if len(aside) != c.aside || c.aside > 0 && !bytes.Equal(bytesOf(t, aside[0]), broken) {
				t.Errorf("よけた索引 = %v", aside)
			}

			personal := must[workspace.ProjectID](t)(a.CreateProject("個人サイト"))
			top := must[workspace.FolderID](t)(a.CreateFolder(personal, "トップ"))
			check(t, a.MoveFile(id, top))
			if got := a.restart(t).file(t, id).Folder; got != top {
				t.Errorf("所属のないファイルを移した後の置き先 = %q, want %q", got, top)
			}
		})
	}
}

func TestRefusedStartChangesNothing(t *testing.T) {
	for _, c := range []struct {
		name    string
		prepare func(folder, catalog string) error
		want    error
	}{
		{"索引が新しい版である", func(_, catalog string) error {
			content, err := os.ReadFile(catalog)
			if err != nil {
				return err
			}
			content[63] = 4
			return os.WriteFile(catalog, content, 0o600)
		}, appfolder.ErrCatalogVersion},
		{"索引の版の番号が負の数である", func(_, catalog string) error { return writeIndex(catalog, "PRAGMA user_version = -1") }, appfolder.ErrCatalogVersion},
		{"前の版の索引を、新しい形に変え終えられない", func(_, catalog string) error {
			return errors.Join(os.Remove(catalog), writeIndex(catalog, nestedIndex+"CREATE INDEX parents ON folders (parent)"))
		}, nil},
		{"索引を読む権限がない", func(_, catalog string) error { return os.Chmod(catalog, 0) }, nil},
		{"保存先がほかのアプリに使われている", func(folder, _ string) error {
			other, err := appfolder.Open(folder)
			if err == nil {
				t.Cleanup(func() { other.Close() })
			}
			return err
		}, appfolder.ErrInUse},
	} {
		a := start(t, t.TempDir())
		must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
		check(t, a.storage.Close())
		check(t, c.prepare(a.path, filepath.Join(a.path, "catalog.sqlite")))
		check(t, os.WriteFile(unfinished(a.path), nil, 0o600))
		before := tree(t, a.path)
		_, err := appfolder.Open(a.path)
		if err == nil || c.want != nil && !errors.Is(err, c.want) {
			t.Errorf("%sときの起動 = %v, want %v", c.name, err, c.want)
		}
		if after := tree(t, a.path); !maps.Equal(after, before) {
			t.Errorf("%sときに起動をやめたのに、%sがある。直し方: 消す処理と書き換える処理を、起動をやめるかを決めた後に移す", c.name, strings.Join(leftovers(before, after), "と"))
		}
	}
}

func unfinished(folder string) string {
	return filepath.Join(folder, "documents", ".aigaki-"+strings.Repeat("0", 32)+".tmp-"+strings.Repeat("0", 16))
}

const (
	childFolder = "AIGAKI_TEST_FOLDER"
	childSource = "AIGAKI_TEST_SOURCE"
	childStop   = "AIGAKI_TEST_STOP"
)

func startChild(t *testing.T, test, folder string, more ...string) (*exec.Cmd, *bufio.Scanner) {
	t.Helper()
	command := exec.Command(os.Args[0], "-test.run=^"+test+"$", "-test.v")
	command.Env = append(append(os.Environ(), childFolder+"="+folder), more...)
	out, err := command.StdoutPipe()
	if err == nil {
		err = command.Start()
	}
	check(t, err)
	t.Cleanup(func() { command.Process.Kill() })
	return command, bufio.NewScanner(out)
}

func waitFor(t *testing.T, lines *bufio.Scanner, want string) {
	t.Helper()
	for lines.Scan() {
		if lines.Text() == want {
			return
		}
		if strings.Contains(lines.Text(), "FAIL") || strings.Contains(lines.Text(), "_test.go") {
			t.Fatalf("子のプロセスが失敗した: %s", lines.Text())
		}
	}
	t.Fatalf("子のプロセスが「%s」まで進まない", want)
}

func kill(t *testing.T, command *exec.Cmd) {
	t.Helper()
	command.Process.Kill()
	command.Wait()
	if status := command.ProcessState.Sys().(syscall.WaitStatus); status.Signal() != syscall.SIGKILL {
		t.Fatalf("強制終了の前に終わった: %v", command.ProcessState)
	}
}

type stopping struct {
	*appfolder.Folder
	at string
}

func (s *stopping) reach(step string) {
	if s.at == step {
		fmt.Println("止まった")
		time.Sleep(time.Minute)
	}
}

func (s *stopping) Place(id document.FileID, folder workspace.FolderID) error {
	s.reach("置き先の前")
	err := s.Folder.Place(id, folder)
	s.reach("置き先の後")
	return err
}

func (s *stopping) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	body, err := s.Folder.Save(version, func(id document.AssetID) (io.ReadCloser, error) {
		s.reach("本体を書く途中")
		return images(id)
	})
	s.reach("本体の後")
	return body, err
}

func (s *stopping) Record(state workspace.State, bodies ...workspace.Body) error {
	err := s.Folder.Record(state, bodies...)
	s.reach("索引の後")
	return err
}

func TestKilledBetweenSteps(t *testing.T) {
	type operation struct {
		name  string
		run   func(t *testing.T, a app, source string)
		steps map[string]bool
		added string
	}
	operations := []operation{
		{"新規", func(t *testing.T, a app, _ string) {
			must[document.FileID](t)(a.CreateFile(a.list(t).Folders[1].ID, "新規"))
		}, map[string]bool{"置き先の前": false, "置き先の後": false, "本体の後": true, "索引の後": true}, "新規"},
		{"名前の変更", func(t *testing.T, a app, _ string) { check(t, a.RenameFile(outsideID, "変更後")) },
			map[string]bool{"本体の後": true, "索引の後": true}, ""},
		{"別名保存", func(t *testing.T, a app, _ string) { must[session.Snapshot](t)(a.SaveAs(outsideID, "別名")) },
			map[string]bool{"置き先の前": false, "置き先の後": false, "本体を書く途中": false, "本体の後": true, "索引の後": true}, "別名"},
		{"取り込み", func(t *testing.T, a app, source string) {
			must[document.FileID](t)(a.Import(source, a.list(t).Folders[1].ID))
		}, map[string]bool{"置き先の前": false, "置き先の後": false, "本体を書く途中": false, "本体の後": true, "索引の後": true}, "旅のしおり"},
	}
	if folder := os.Getenv(childFolder); folder != "" {
		name, step, _ := strings.Cut(os.Getenv(childStop), "/")
		stop := &stopping{}
		a := startWith(t, folder, func(f *appfolder.Folder) workspace.Storage { stop.Folder = f; return stop })
		stop.at = step
		for _, operation := range operations {
			if operation.name == name {
				operation.run(t, a, os.Getenv(childSource))
			}
		}
		t.Fatal("止まらずに終わった")
	}
	const importedID document.FileID = "IMPORTEDAAAAAAAAAAAAAAAAAA"
	for _, operation := range operations {
		for step, saved := range operation.steps {
			t.Run(operation.name+"、"+step, func(t *testing.T) {
				a := start(t, t.TempDir())
				signup, checkout := a.folders(t)
				must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
				original := bytesOf(t, a.body(outsideID))
				check(t, a.storage.Close())
				source := outside(t, importedID)
				imported := bytesOf(t, source)

				command, lines := startChild(t, "TestKilledBetweenSteps", a.path, childSource+"="+source, childStop+"="+operation.name+"/"+step)
				waitFor(t, lines, "止まった")
				unfinished := must[[]string](t)(filepath.Glob(filepath.Join(a.path, "documents", ".aigaki-*")))
				if (len(unfinished) > 0) != (step == "本体を書く途中") {
					t.Errorf("止めた時の一時ファイル = %v", unfinished)
				}
				kill(t, command)

				a = start(t, a.path)
				a.matchesBodies(t)
				first := a.file(t, outsideID)
				if first.Folder != signup {
					t.Errorf("前からあるファイルの置き先 = %q", first.Folder)
				}
				var added []workspace.File
				for _, file := range a.list(t).Files {
					if file.ID != outsideID {
						added = append(added, file)
					}
				}
				if operation.added == "" {
					if first.Name != "変更後" || first.Revision != 1 || len(added) != 0 {
						t.Errorf("起動し直した後の一覧 = %+v %+v", first, added)
					}
					return
				}
				if !bytes.Equal(bytesOf(t, a.body(outsideID)), original) {
					t.Error("元のファイルが変わった")
				}
				folder := checkout
				if operation.name == "別名保存" {
					folder = signup
				}
				if !saved && len(added) != 0 || saved && (len(added) != 1 || added[0].Name != operation.added || added[0].Folder != folder) {
					t.Errorf("起動し直した後に増えたファイル = %+v", added)
				}
				if operation.name == "取り込み" {
					if !bytes.Equal(bytesOf(t, source), imported) {
						t.Error("取り込みの元のファイルが変わった")
					}
					again := must[document.FileID](t)(a.Import(source, checkout))
					if copied := again != importedID; copied != saved {
						t.Errorf("もう一度取り込んだ識別子 = %q", again)
					}
				}
			})
		}
	}
}

func TestKilledWhileManaging(t *testing.T) {
	if folder := os.Getenv(childFolder); folder != "" {
		a := start(t, folder)
		folders := a.list(t).Folders
		for i := 0; ; i++ {
			check(t, a.RenameFile(outsideID, numbered(i)))
			check(t, a.MoveFile(outsideID, folders[i%2].ID))
			must[document.FileID](t)(a.CreateFile(folders[1].ID, "新規"))
			fmt.Println("終えた")
		}
	}
	t.Parallel()
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	stale, rounds := 0, 0
	for ; rounds < 40 || stale == 0 && rounds < 400; rounds++ {
		check(t, a.storage.Close())
		command, lines := startChild(t, "TestKilledWhileManaging", a.path)
		waitFor(t, lines, "終えた")
		time.Sleep(time.Duration(rounds%40) * 1700 * time.Microsecond)
		kill(t, command)

		storage, err := appfolder.Open(a.path)
		check(t, err)
		index := must[workspace.Index](t)(storage.Index())
		check(t, storage.Close())
		for _, file := range index.Files {
			if summary, err := opened(a.body(file.ID), designfile.Summarize); err == nil && (file.Body != workspace.Body(summary) || file.State != workspace.Present) {
				stale++
			}
		}
		a = start(t, a.path)
		a.matchesBodies(t)
		for _, file := range a.list(t).Files {
			if file.Folder != signup && file.Folder != checkout {
				t.Fatalf("%d 回目: 置き先を失った: %+v", rounds, file)
			}
		}
	}
	t.Logf("%d 回のうち、索引が本体とずれたファイルは、のべ %d 件", rounds, stale)
	if stale == 0 {
		t.Error("本体と索引がずれた時点で、1 度も止められていない")
	}
}

func TestSecondAppCannotUseTheSameFolder(t *testing.T) {
	if folder := os.Getenv(childFolder); folder != "" {
		a := start(t, folder)
		must[document.FileID](t)(a.CreateFile(a.list(t).Folders[0].ID, "1 つ目"))
		fmt.Println("使っている")
		time.Sleep(time.Minute)
		t.Fatal("強制終了されなかった")
	}
	a := start(t, t.TempDir())
	a.folders(t)
	check(t, a.storage.Close())
	command, lines := startChild(t, "TestSecondAppCannotUseTheSameFolder", a.path)
	waitFor(t, lines, "使っている")
	writing := unfinished(a.path)
	check(t, os.WriteFile(writing, nil, 0o600))
	_, err := appfolder.Open(a.path)
	refuses(t, "使用中の保存先", err, appfolder.ErrInUse)
	if _, err := os.Stat(writing); err != nil {
		t.Errorf("1 つ目が書いている一時ファイルを消した: %v", err)
	}
	kill(t, command)
	a = start(t, a.path)
	if files := a.list(t).Files; len(files) != 1 || files[0].Name != "1 つ目" {
		t.Errorf("1 つ目を止めた後の一覧 = %+v", files)
	}
	a.matchesBodies(t)
}
