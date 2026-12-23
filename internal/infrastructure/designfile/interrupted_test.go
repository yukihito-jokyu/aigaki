package designfile_test

import (
	"archive/zip"
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
)

func named(t testing.TB, name string, revision int) (session.Snapshot, images) {
	contents, originals := sample()
	contents.Settings.Name = name
	page := contents.Pages["page1"]
	page.Name = name
	contents.Pages["page1"] = page
	return snapshot(t, contents, revision), originals
}

func withPhoto(t testing.TB, version session.Snapshot) session.Snapshot {
	contents := version.Document.Contents()
	contents.Assets["added"] = document.Asset{Type: document.PNG, Width: 1, Height: 1}
	return snapshot(t, contents, version.Revision)
}

func TestFailedSavesKeepTheLastFile(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	failure := errors.New("読めない画像")
	other := next.Document.Contents()
	other.ID = "other"
	long := next.Document.Contents()
	longPage := document.PageID(strings.Repeat("長", 1<<13))
	long.Settings.PageOrder = append(long.Settings.PageOrder, longPage)
	long.Pages[longPage] = document.Page{}
	for _, c := range []struct {
		name     string
		version  session.Snapshot
		original func(document.AssetID) (io.ReadCloser, error)
		want     error
	}{
		{"ZIP の名前に収まらない識別子", snapshot(t, long, 2), originals.open, nil},
		{"画像の途中で読めなくなる", withPhoto(t, next), func(document.AssetID) (io.ReadCloser, error) {
			return io.NopCloser(io.MultiReader(strings.NewReader(strings.Repeat("途中", 1<<20)), failing{failure})), nil
		}, failure},
		{"画像の元データがない", withPhoto(t, next), images(nil).open, os.ErrNotExist},
		{"本体が別のファイルになっている", snapshot(t, other, 2), originals.open, designfile.ErrOtherFile},
	} {
		t.Run(c.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "file.aigaki")
			write(t, path, saved, originals)
			if err := designfile.Write(path, c.version, c.original); err == nil || c.want != nil && !errors.Is(err, c.want) {
				t.Errorf("保存 = %v, want %v", err, c.want)
			}
			holds(t, path, saved, originals)
			alone(t, path)
		})
	}
}

type failing struct{ err error }

func (f failing) Read([]byte) (int, error) { return 0, f.err }

func TestUnreadableTargetIsNotOverwritten(t *testing.T) {
	version, originals := named(t, "後", 2)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	for _, c := range []struct {
		name   string
		damage func()
		want   error
	}{
		{"壊れている", func() {
			if err := os.WriteFile(path, []byte("ZIP ではない"), 0o600); err != nil {
				t.Fatal(err)
			}
		}, zip.ErrFormat},
		{"新しい版", func() {
			write(t, path, version, originals)
			pack(t, path, replaceIn("manifest.json", `"formatVersion":1`, `"formatVersion":2`)(unpack(t, path)))
		}, designfile.ErrVersion},
	} {
		if err := os.RemoveAll(path); err != nil {
			t.Fatal(err)
		}
		c.damage()
		before, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := designfile.Write(path, version, originals.open); !errors.Is(err, c.want) {
			t.Errorf("%s本体への保存 = %v, want %v", c.name, err, c.want)
		}
		if after, err := os.ReadFile(path); err != nil || string(after) != string(before) {
			t.Errorf("%s本体が変わった: %v", c.name, err)
		}
		alone(t, path)
	}
}

func TestUndoIsSavedAfterFolderSyncFailure(t *testing.T) {
	before, originals := named(t, "前", 1)
	after, _ := named(t, "後", 2)
	after = withPhoto(t, after)
	originals["added"] = []byte("追加")
	folder := t.TempDir()
	path := filepath.Join(folder, "file.aigaki")
	write(t, path, before, originals)

	t.Cleanup(func() { os.Chmod(folder, 0o700) })
	err := designfile.Write(path, after, func(id document.AssetID) (io.ReadCloser, error) {
		if err := os.Chmod(folder, 0o300); err != nil {
			t.Fatal(err)
		}
		return originals.open(id)
	})
	if !errors.Is(err, os.ErrPermission) {
		t.Fatalf("フォルダを同期できない保存 = %v", err)
	}
	if err := os.Chmod(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	holds(t, path, after, originals)

	undone := withPhoto(t, before)
	undone.Revision = 3
	write(t, path, undone, nil)
	holds(t, path, undone, originals)
}

func TestReusedRevisionDoesNotKeepOldPages(t *testing.T) {
	saved, originals := named(t, "本体", 5)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	same, _ := named(t, "同じ番号の別の中身", 5)
	write(t, path, same, nil)
	holds(t, path, same, originals)
}

const saverFolder = "AIGAKI_TEST_SAVER_FOLDER"

func saveAndWait(t *testing.T, path string) {
	version, _ := named(t, "途中", 2)
	err := designfile.Write(path, withPhoto(t, version), func(document.AssetID) (io.ReadCloser, error) {
		return io.NopCloser(io.MultiReader(strings.NewReader(strings.Repeat("途中", 1<<20)), waiting{})), nil
	})
	t.Fatalf("保存が終わった: %v", err)
}

func saveForever(t *testing.T, path string) {
	for revision := 2; ; revision++ {
		version, originals := named(t, fmt.Sprint(revision), revision)
		write(t, path, version, originals)
		fmt.Println("保存した", revision)
	}
}

type waiting struct{}

func (waiting) Read([]byte) (int, error) {
	fmt.Println("書いている")
	time.Sleep(time.Minute)
	return 0, errors.New("強制終了されなかった")
}

func startSaver(t *testing.T, folder string) (*exec.Cmd, *bufio.Scanner) {
	t.Helper()
	command := exec.Command(os.Args[0], "-test.run=^"+t.Name()+"$", "-test.v")
	command.Env = append(os.Environ(), saverFolder+"="+folder)
	out, err := command.StdoutPipe()
	if err == nil {
		err = command.Start()
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { command.Process.Kill() })
	return command, bufio.NewScanner(out)
}

func killed(t *testing.T, command *exec.Cmd) {
	t.Helper()
	command.Process.Kill()
	command.Wait()
	if status := command.ProcessState.Sys().(syscall.WaitStatus); status.Signal() != syscall.SIGKILL {
		t.Fatalf("強制終了の前に終わった: %v", command.ProcessState)
	}
}

func TestKilledWhileWriting(t *testing.T) {
	if folder := os.Getenv(saverFolder); folder != "" {
		saveAndWait(t, filepath.Join(folder, "file.aigaki"))
	}
	saved, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	command, lines := startSaver(t, filepath.Dir(path))
	for lines.Scan() && lines.Text() != "書いている" {
	}
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil || len(entries) != 2 {
		t.Fatalf("書きかけのファイルがない: %v, %v", entries, err)
	}
	killed(t, command)
	holds(t, path, saved, originals)

	next, _ := named(t, "後", 2)
	write(t, path, next, nil)
	holds(t, path, next, originals)
	alone(t, path)
}

func TestKilledAtAnyMoment(t *testing.T) {
	if folder := os.Getenv(saverFolder); folder != "" {
		saveForever(t, filepath.Join(folder, "file.aigaki"))
	}
	t.Parallel()
	unfinished := 0
	for i := range 40 {
		first, originals := named(t, "1", 1)
		path := filepath.Join(t.TempDir(), "file.aigaki")
		write(t, path, first, originals)
		command, lines := startSaver(t, filepath.Dir(path))
		for lines.Scan() && !strings.HasPrefix(lines.Text(), "保存した") {
		}
		time.Sleep(time.Duration(i) * 1300 * time.Microsecond)
		command.Process.Kill()
		last := 2
		for lines.Scan() {
			fmt.Sscanf(lines.Text(), "保存した %d", &last)
		}
		killed(t, command)
		got, err := opened(path, designfile.Read)
		if err != nil {
			t.Fatal(err)
		}
		if got.Revision != last && got.Revision != last+1 {
			t.Fatalf("保存を終えた番号 %d の後に止めると、番号 %d になった", last, got.Revision)
		}
		want, _ := named(t, fmt.Sprint(got.Revision), got.Revision)
		holds(t, path, want, originals)
		if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) > 1 {
			unfinished++
		}
		want.Revision++
		write(t, path, want, nil)
		alone(t, path)
	}
	if unfinished < 5 {
		t.Errorf("書きかけで止まった回が %d 回しかない", unfinished)
	}
	t.Logf("40 回のうち、書きかけで止まったのは %d 回", unfinished)
}

func mount(t *testing.T, fileSystem, size string) string {
	t.Helper()
	folder := t.TempDir()
	image, disk := filepath.Join(folder, "disk.dmg"), filepath.Join(folder, "disk")
	run := func(args ...string) {
		t.Helper()
		if out, err := exec.Command("hdiutil", args...).CombinedOutput(); err != nil {
			t.Fatalf("hdiutil %v: %v\n%s", args, err, out)
		}
	}
	run("create", "-quiet", "-size", size, "-fs", fileSystem, "-volname", "aigaki-test", image)
	// 強制終了されたプロセスは t.Cleanup を実行しないが、パイプは OS が閉じる。
	detach := exec.Command("sh", "-c", `trap "" INT TERM HUP; cat; hdiutil detach -quiet -force "$0"`, disk)
	running, err := detach.StdinPipe()
	if err == nil {
		err = detach.Start()
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		running.Close()
		if err := detach.Wait(); err != nil {
			t.Errorf("ディスクイメージを外せない: %v", err)
		}
	})
	run("attach", "-quiet", "-nobrowse", "-mountpoint", disk, image)
	return disk
}

func TestFullDiskKeepsTheLastFile(t *testing.T) {
	t.Parallel()
	disk := mount(t, "HFS+", "8m")
	saved, originals := named(t, "前", 1)
	documents := filepath.Join(disk, "documents")
	if err := os.Mkdir(documents, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(documents, "file.aigaki")
	write(t, path, saved, originals)
	next, _ := named(t, "後", 2)
	next = withPhoto(t, next)
	originals["added"] = []byte(strings.Repeat("大きな画像", 1<<20))
	if err := designfile.Write(path, next, originals.open); !errors.Is(err, syscall.ENOSPC) {
		t.Errorf("空きのないディスクへの保存 = %v", err)
	}
	holds(t, path, saved, originals)
	alone(t, path)

	originals["added"] = []byte("小さな画像")
	write(t, path, next, originals)
	holds(t, path, next, originals)
}
