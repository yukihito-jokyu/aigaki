package designfile_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"maps"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
)

func TestSavingThroughALinkKeepsTheLink(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	real, link := filepath.Join(t.TempDir(), "real.aigaki"), filepath.Join(t.TempDir(), "link.aigaki")
	write(t, real, saved, originals)
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	linkFolder := filepath.Dir(link)
	t.Cleanup(func() { os.Chmod(linkFolder, 0o700) })
	for _, permissions := range []os.FileMode{0o700, 0o500} {
		if err := os.Chmod(linkFolder, permissions); err != nil {
			t.Fatal(err)
		}
		write(t, link, next, nil)
		if to, err := os.Readlink(link); err != nil || to != real {
			t.Errorf("リンク先 = %q, %v", to, err)
		}
	}
	holds(t, real, next, originals)
	alone(t, link)
	alone(t, real)
}

func TestSavingThroughABrokenLinkFails(t *testing.T) {
	version, originals := named(t, "前", 1)
	link := filepath.Join(t.TempDir(), "link.aigaki")
	if err := os.Symlink("ない.aigaki", link); err != nil {
		t.Fatal(err)
	}
	if err := designfile.Write(link, version, originals.open); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("リンク先がない保存 = %v", err)
	}
	if to, err := os.Readlink(link); err != nil || to != "ない.aigaki" {
		t.Errorf("リンク先 = %q, %v", to, err)
	}
	alone(t, link)
}

func permissions(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestNewFileHasOrdinaryPermissions(t *testing.T) {
	version, originals := named(t, "前", 1)
	path, ordinary := filepath.Join(t.TempDir(), "file.aigaki"), filepath.Join(t.TempDir(), "ordinary")
	write(t, path, version, originals)
	if f, err := os.Create(ordinary); err != nil || f.Close() != nil {
		t.Fatal(err)
	}
	if got, want := permissions(t, path), permissions(t, ordinary); got != want {
		t.Errorf("新しいファイルの権限 = %o, want %o", got, want)
	}
}

func TestSavingKeepsPermissionsAndAttributes(t *testing.T) {
	version, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, version, originals)
	attributes := map[string]string{
		"com.apple.metadata:_kMDItemUserTags": "62706c6973743030a101545265640a36080a00000000000001010000000000000002000000000000000000000000000000000f",
		"aigaki.test":                         "00ff",
	}
	xattr := func(args ...string) string {
		t.Helper()
		out, err := exec.Command("xattr", append(args, path)...).CombinedOutput()
		if err != nil {
			t.Fatalf("xattr %v: %v\n%s", args, err, out)
		}
		return string(bytes.ToLower(bytes.Join(bytes.Fields(out), nil)))
	}
	for name, value := range attributes {
		xattr("-wx", name, value)
	}
	for _, want := range []os.FileMode{0o640, 0o666, 0o600, 0o444} {
		if err := os.Chmod(path, want); err != nil {
			t.Fatal(err)
		}
		version.Revision++
		write(t, path, version, nil)
		if got := permissions(t, path); got != want {
			t.Errorf("保存の後の権限 = %o, want %o", got, want)
		}
		for name, value := range attributes {
			if got := xattr("-px", name); got != value {
				t.Errorf("保存の後の %s = %s, want %s", name, got, value)
			}
		}
	}
	holds(t, path, version, originals)
}

func group(t *testing.T, path string) int {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return int(info.Sys().(*syscall.Stat_t).Gid)
}

func TestSavingKeepsTheGroup(t *testing.T) {
	version, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, version, originals)
	groups, err := os.Getgroups()
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(groups, func(id int) bool { return id != group(t, path) })
	if i < 0 {
		t.Fatalf("フォルダと違うグループに属していない: %v", groups)
	}
	if err := errors.Join(os.Chown(path, -1, groups[i]), os.Chmod(path, 0o660)); err != nil {
		t.Fatal(err)
	}
	version.Revision++
	write(t, path, version, nil)
	if gid, got := group(t, path), permissions(t, path); gid != groups[i] || got != 0o660 {
		t.Errorf("保存の後のグループ = %d、権限 = %o, want %d、660", gid, got, groups[i])
	}
	holds(t, path, version, originals)
}

func TestAnotherGroupGainsNoAccess(t *testing.T) {
	// macOS の /tmp は、利用者が属さない wheel グループのフォルダで、中に作ったファイルもそのグループになる。
	t.Setenv("TMPDIR", "/tmp")
	for before, want := range map[os.FileMode]os.FileMode{0o660: 0o600, 0o640: 0o600, 0o644: 0o644, 0o664: 0o644, 0o666: 0o666} {
		version, originals := named(t, "前", 1)
		folder := t.TempDir()
		path := filepath.Join(folder, "file.aigaki")
		write(t, path, version, originals)
		if err := errors.Join(os.Chmod(path, before), os.Chown(folder, -1, os.Getgid())); err != nil {
			t.Fatal(err)
		}
		if group(t, path) == os.Getgid() {
			t.Fatal("本体が、利用者の属さないグループになっていない")
		}
		version.Revision++
		write(t, path, version, nil)
		if gid, got := group(t, path), permissions(t, path); gid != os.Getgid() || got != want {
			t.Errorf("権限 %o の本体を保存した後のグループ = %d、権限 = %o, want %d、%o", before, gid, got, os.Getgid(), want)
		}
		holds(t, path, version, originals)
	}
}

func TestSaveFailsWhenAttributesCannotBeKept(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	for _, args := range [][]string{
		{"xattr", "-w", "aigaki.test", "値", path},
		{"chmod", "+a", "everyone deny writeextattr,file_inherit", filepath.Dir(path)},
	} {
		if out, err := exec.Command(args[0], args[1:]...).CombinedOutput(); err != nil {
			t.Fatalf("%v: %v\n%s", args, err, out)
		}
	}
	if err := designfile.Write(path, next, originals.open); !errors.Is(err, os.ErrPermission) || !strings.Contains(err.Error(), "拡張属性") {
		t.Errorf("拡張属性を書けないフォルダでの保存 = %v", err)
	}
	holds(t, path, saved, originals)
	alone(t, path)
}

func TestFileChangedBeforeTheCheckIsNotSaved(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	next = withPhoto(t, next)
	otherRevision, otherContents := next, withPhoto(t, saved)
	otherRevision.Revision++
	otherContents.Revision = next.Revision
	originals["added"] = []byte("追加")
	// archive/zip は、先頭から数えた位置にも一覧があればそちらを読むので、別の ZIP の一覧の位置をずらす。
	longer := maps.Clone(originals)
	longer["added"] = bytes.Repeat(originals["added"], 1<<10)
	for name, other := range map[string]session.Snapshot{"番号が違う": otherRevision, "中身が違う": otherContents} {
		t.Run(name, func(t *testing.T) {
			folder, elsewhere := t.TempDir(), filepath.Join(t.TempDir(), "other.aigaki")
			path := filepath.Join(folder, "file.aigaki")
			write(t, path, saved, originals)
			write(t, elsewhere, other, longer)
			content, err := os.ReadFile(elsewhere)
			if err != nil {
				t.Fatal(err)
			}
			err = designfile.Write(path, next, func(id document.AssetID) (io.ReadCloser, error) {
				unfinished, err := filepath.Glob(filepath.Join(folder, ".aigaki-*"))
				if err != nil || len(unfinished) != 1 {
					t.Fatalf("書きかけのファイル = %q, %v", unfinished, err)
				}
				f, err := os.OpenFile(unfinished[0], os.O_WRONLY, 0)
				if err != nil {
					t.Fatal(err)
				}
				// ZIP は末尾の一覧から読むので、後ろに置いた別の ZIP が、このファイルの中身になる。
				if _, err := f.WriteAt(content, 1<<20); err != nil {
					t.Fatal(err)
				}
				return originals.open(id)
			})
			if err == nil || !strings.Contains(err.Error(), "保存する文書と違います") {
				t.Errorf("一時ファイルを書き換えられた保存 = %v", err)
			}
			holds(t, path, saved, originals)
			alone(t, path)
		})
	}
}

func leaveUnfinished(t *testing.T, path string) string {
	t.Helper()
	folder := filepath.Dir(path)
	version, originals := named(t, "書きかけ", 1)
	before, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	var added []string
	stop := errors.New("途中で止める")
	err = designfile.Write(path, withPhoto(t, version), func(id document.AssetID) (io.ReadCloser, error) {
		if id != "added" {
			return originals.open(id)
		}
		during, err := os.ReadDir(folder)
		if err != nil {
			return nil, err
		}
		for _, entry := range during {
			if !slices.ContainsFunc(before, func(e os.DirEntry) bool { return e.Name() == entry.Name() }) {
				added = append(added, entry.Name())
			}
		}
		return nil, stop
	})
	if !errors.Is(err, stop) || len(added) != 1 {
		t.Fatalf("書きかけのファイル = %q, %v", added, err)
	}
	if err := os.WriteFile(filepath.Join(folder, added[0]), []byte("書きかけ"), 0o600); err != nil {
		t.Fatal(err)
	}
	return added[0]
}

func exists(t *testing.T, path string) bool {
	t.Helper()
	_, err := os.Lstat(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	return err == nil
}

func TestOnlyUnfinishedSavesAreRemoved(t *testing.T) {
	version, originals := named(t, "前", 1)
	folder := t.TempDir()
	path := filepath.Join(folder, "file.aigaki")
	unfinished := leaveUnfinished(t, path)
	fixed := strings.TrimRight(unfinished, "0123456789abcdef")
	files := []string{
		unfinished + "0",
		unfinished[:len(unfinished)-1],
		unfinished + ".txt",
		"a" + unfinished,
		unfinished[1:],
		fixed + "personal-notes",
		fixed + "ABCDEF0123456789",
		leaveUnfinished(t, filepath.Join(folder, "other.aigaki")),
	}
	for _, name := range files {
		if err := os.WriteFile(filepath.Join(folder, name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	directory, link := filepath.Join(folder, fixed+"000000000000000d"), filepath.Join(folder, fixed+"000000000000000e")
	if err := errors.Join(os.Mkdir(directory, 0o700), os.Symlink(files[0], link)); err != nil {
		t.Fatal(err)
	}
	write(t, path, version, originals)

	for _, name := range files {
		if content, err := os.ReadFile(filepath.Join(folder, name)); err != nil || string(content) != name {
			t.Errorf("利用者のファイルが変わった: %q, %v", content, err)
		}
	}
	if !exists(t, directory) || !exists(t, link) {
		t.Error("フォルダかリンクを消した")
	}
	if exists(t, filepath.Join(folder, unfinished)) {
		t.Error("書きかけの一時ファイルが残った")
	}

	if err := designfile.RemoveUnfinished(folder); err != nil {
		t.Fatal(err)
	}
	others, last := files[:len(files)-1], files[len(files)-1]
	for _, name := range others {
		if !exists(t, filepath.Join(folder, name)) {
			t.Errorf("フォルダの片付けが、利用者のファイル %q を消した", name)
		}
	}
	if !exists(t, path) || !exists(t, directory) || !exists(t, link) {
		t.Error("フォルダの片付けが、本体、フォルダ、リンクのどれかを消した")
	}
	if exists(t, filepath.Join(folder, last)) {
		t.Error("フォルダの片付けの後に、ほかの本体の一時ファイルが残った")
	}
}

func TestLongNamesCanBeSaved(t *testing.T) {
	first, originals := named(t, "前", 1)
	second, _ := named(t, "後", 2)
	// APFS の名前の上限は、UTF-16 で 255 単位である。
	for title, name := range map[string]string{
		"ASCII の 234 文字": strings.Repeat("a", 227) + ".aigaki",
		"ASCII の 255 文字": strings.Repeat("a", 248) + ".aigaki",
		"NFC の 255 単位":   strings.Repeat("が", 248) + ".aigaki",
		"NFD の 255 単位":   strings.Repeat("か\u3099", 124) + ".aigaki",
	} {
		t.Run(title, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), name)
			write(t, path, first, originals)
			leaveUnfinished(t, path)
			write(t, path, second, nil)
			holds(t, path, second, originals)
			if entries, err := os.ReadDir(filepath.Dir(path)); err != nil || len(entries) != 1 {
				t.Errorf("本体のほかにファイルが残った: %v, %v", entries, err)
			}
		})
	}
}

func TestSimilarNamesDoNotLoseFiles(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("a", 240)
	pairs := map[string][2]string{
		"NFC と NFD":  {"がぎぐ.aigaki", "か\u3099き\u3099く\u3099.aigaki"},
		"大文字と小文字":    {"File.aigaki", "file.aigaki"},
		"長い名前の末尾が違う": {long + "1.aigaki", long + "2.aigaki"},
	}
	for volume, folder := range map[string]string{
		"起動ボリューム":      t.TempDir(),
		"大文字と小文字を区別する": mount(t, "Case-sensitive APFS", "16m"),
	} {
		for title, names := range pairs {
			t.Run(volume+"/"+title, func(t *testing.T) {
				folder, err := os.MkdirTemp(folder, "")
				if err != nil {
					t.Fatal(err)
				}
				one, other := filepath.Join(folder, names[0]), filepath.Join(folder, names[1])
				first, originals := named(t, "前", 1)
				second, _ := named(t, "後", 2)
				write(t, one, first, originals)
				unfinished := filepath.Join(folder, leaveUnfinished(t, one))
				write(t, other, second, originals)

				a, errA := os.Stat(one)
				b, errB := os.Stat(other)
				if err := errors.Join(errA, errB); err != nil {
					t.Fatal(err)
				}
				same := os.SameFile(a, b)
				t.Logf("同じファイル = %v", same)
				if same {
					first = second
				} else if !exists(t, unfinished) {
					t.Error("別の本体の保存が、書きかけのファイルを消した")
				}
				holds(t, one, first, originals)
				holds(t, other, second, originals)
				write(t, one, first, nil)
				if exists(t, unfinished) {
					t.Error("同じ名前の次の保存が、書きかけのファイルを残した")
				}
			})
		}
	}
}

func TestFileReplacedWhileSavingIsNotOverwritten(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	next = withPhoto(t, next)
	contents := saved.Document.Contents()
	contents.ID = "other"
	other := snapshot(t, contents, 1)
	for name, existing := range map[string]bool{"本体がある": true, "本体がない": false} {
		t.Run(name, func(t *testing.T) {
			path, arriving := filepath.Join(t.TempDir(), "file.aigaki"), filepath.Join(t.TempDir(), "other.aigaki")
			if existing {
				write(t, path, saved, originals)
			}
			write(t, arriving, other, originals)
			moved := false
			err := designfile.Write(path, next, func(id document.AssetID) (io.ReadCloser, error) {
				if id != "added" {
					return originals.open(id)
				}
				moved = true
				return io.NopCloser(bytes.NewReader(nil)), os.Rename(arriving, path)
			})
			if !moved || !errors.Is(err, designfile.ErrOtherFile) {
				t.Errorf("置き換わった保存先への保存 = %v", err)
			}
			holds(t, path, other, originals)
			alone(t, path)
		})
	}
}

func TestFileRemovedWhileSavingIsNotRecreated(t *testing.T) {
	saved, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	err := designfile.Write(path, withPhoto(t, saved), func(document.AssetID) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(nil)), os.Remove(path)
	})
	if !errors.Is(err, os.ErrNotExist) {
		t.Errorf("本体がなくなった保存 = %v", err)
	}
	if entries, err := os.ReadDir(filepath.Dir(path)); err != nil || len(entries) != 0 {
		t.Errorf("ファイルが残った: %v, %v", entries, err)
	}
}

func flip(t *testing.T, path, name string) []byte {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range r.File {
		if f.Name == name {
			at, err := f.DataOffset()
			if err != nil {
				t.Fatal(err)
			}
			content[at+int64(f.CompressedSize64)/2] ^= 0xff
		}
	}
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}
	return content
}

func TestSavingRepairsBrokenPages(t *testing.T) {
	const page = "pages/page1.json"
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	for name, damage := range map[string]func(path string){
		"ページがない":                       func(path string) { pack(t, path, without(page)(unpack(t, path))) },
		"ページが JSON でない":                func(path string) { pack(t, path, replaceIn(page, `{`, ``)(unpack(t, path))) },
		"ページの 1 バイトが変わった":              func(path string) { flip(t, path, page) },
		"document.json の 1 バイトが変わった":   func(path string) { flip(t, path, "document.json") },
		"components.json の 1 バイトが変わった": func(path string) { flip(t, path, "components.json") },
		"variables.json の 1 バイトが変わった":  func(path string) { flip(t, path, "variables.json") },
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "file.aigaki")
			write(t, path, saved, originals)
			damage(path)
			if _, err := opened(path, designfile.Read); err == nil {
				t.Fatal("壊した本体を読めた")
			}
			write(t, path, next, nil)
			holds(t, path, next, originals)
		})
	}
}

func TestBrokenImageIsNotCopied(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	damaged := flip(t, path, "assets/png.png")
	if err := designfile.Write(path, next, originals.open); !errors.Is(err, zip.ErrChecksum) {
		t.Errorf("壊れた画像を写す保存 = %v", err)
	}
	if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, damaged) {
		t.Errorf("失敗した保存が本体を変えた: %v", err)
	}
	alone(t, path)
}

func TestBrokenManifestIsNotOverwritten(t *testing.T) {
	const manifest = "manifest.json"
	saved, originals := named(t, "前", 7)
	next, _ := named(t, "後", 8)
	savedAt := regexp.MustCompile(`"savedAt":"[^"]*",`)
	noRevision := replaceIn(manifest, `"revision":7,`, ``)
	for name, damage := range map[string]func([]entry) []entry{
		"番号がない":    noRevision,
		"番号が null": replaceIn(manifest, `"revision":7`, `"revision":null`),
		"保存日時がない": func(entries []entry) []entry {
			entries[0].content = savedAt.ReplaceAll(entries[0].content, nil)
			return entries
		},
		"一覧がない": func(entries []entry) []entry {
			entries[0].content = append(entries[0].content[:bytes.Index(entries[0].content, []byte(`,"required"`))], '}')
			return entries
		},
		"一覧にページが足りない":   replaceIn(manifest, `"pages/page1.json",`, ``),
		"一覧に余分な名前がある":   replaceIn(manifest, `"document.json",`, `"document.json","ほか.json",`),
		"知らない項目がある":     replaceIn(manifest, `"revision":7`, `"revision":7,"影":1`),
		"番号がなく、ページも壊れた": func(entries []entry) []entry { return replaceIn("pages/page1.json", `{`, ``)(noRevision(entries)) },
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "file.aigaki")
			write(t, path, saved, originals)
			whole := unpack(t, path)
			pack(t, path, damage(unpack(t, path)))
			if bytes.Equal(unpack(t, path)[0].content, whole[0].content) {
				t.Fatal("manifest.json を壊していない")
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := opened(path, designfile.Read); err == nil || !strings.Contains(err.Error(), manifest) {
				t.Errorf("読み込み = %v", err)
			}
			if err := designfile.Write(path, next, originals.open); err == nil || !strings.Contains(err.Error(), manifest) {
				t.Errorf("保存 = %v", err)
			}
			if after, err := os.ReadFile(path); err != nil || !bytes.Equal(after, before) {
				t.Errorf("失敗した保存が本体を変えた: %v", err)
			}
			alone(t, path)
		})
	}
}

func TestOnlyTheSocketIsRemoved(t *testing.T) {
	folder, err := os.MkdirTemp("/tmp", "aigaki")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(folder) })
	path := func(name string) string { return filepath.Join(folder, name) }
	for _, name := range []string{"app.sock", "app.sock2"} {
		listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: path(name), Net: "unix"})
		if err != nil {
			t.Fatal(err)
		}
		listener.SetUnlinkOnClose(false)
		listener.Close()
	}
	if err := errors.Join(os.WriteFile(path("file"), []byte("中身"), 0o600), os.Mkdir(path("folder"), 0o700), os.Symlink("app.sock2", path("link"))); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"app.sock", "file", "folder", "link", "ない"} {
		if err := designfile.RemoveSocket(path(name)); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	entries, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	var left []string
	for _, entry := range entries {
		left = append(left, entry.Name())
	}
	if want := []string{"app.sock2", "file", "folder", "link"}; !slices.Equal(left, want) {
		t.Errorf("残ったもの = %q, want %q", left, want)
	}
}
