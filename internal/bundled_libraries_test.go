package internal_test

import (
	"crypto/sha256"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

const (
	unknown  = "不明"
	harmless = "影響しない"
	accepted = "人が受け入れた（2026-12-23、#68）。#26、#27 に着手する前と、配布の前に見直す"
	replaced = "人が、CanvasKit をやめて Canvas 2D に書き直すと決めた（2026-12-27、#191）。書き直すまでは、この版を使う"
	outside  = "パッケージのフォルダの外にあり、中身を確かめられない"
)

const bundleFix = `アプリに入る C と C++ のライブラリは、internal/bundled_libraries_test.go の bundles に版と既知の脆弱性を書いてから、足すか上げる。@jsquash/webp 1.5.0 は最新の安定版だが、中の libwebp 1.1.0 に CVE-2023-1999 があり、npm の名前で調べても出てこなかった。直し方:
- 中のライブラリの名前と版を、配布物の中の版の文字列、同じコミットのヘッダー、公式のビルドの設定のどれかで確かめる。推測で書かない。
- 脆弱性は、npm や Go のモジュールの名前ではなく、中のライブラリの名前と版で、NVD（https://nvd.nist.gov/vuln/search）とそのライブラリの公式の勧告から探す。
- 影響する脆弱性があれば、直した版を含むものに替える。替えられないなら、影響する経路を issue に書き、受け入れるかを人に決めてもらう。自分で受け入れない。
- bundles に、中身の SHA-256、調べた日、版とその出典、見つけた脆弱性、影響する経路、人の判断を書く。アプリから外したものは行を消す。
- パッケージのフォルダの外にあるライブラリ（pkg-config、外の -L や .a）は、中身を確かめられないので使わない。ソースか .a を、パッケージのフォルダに置く。
- 版を確かめられなければ「不明」と書く。このテストは失敗したままになるので、版の分かる配布物に替えるか、人に聞く。`

type bundle struct {
	name, sum, build, searched string
	libraries                  []library
}

type library struct {
	name, version, source string
	known                 []vulnerability
}

type vulnerability struct {
	id, route, decision string
}

var bundles = []bundle{
	{
		"github.com/mattn/go-sqlite3 v1.14.55",
		"2cfe60dc03e74786d5580a7d236dd67aa7cc7d29fdb243c363faca6cc31dadfd",
		"https://github.com/mattn/go-sqlite3/tree/v1.14.55",
		"2026-12-23",
		[]library{
			{"SQLite", "3.55.0", "https://github.com/mattn/go-sqlite3/blob/v1.14.55/sqlite3-binding.h", []vulnerability{
				{"CVE-2026-152923、CVE-2026-154739 から CVE-2026-154742", "FTS5 を付けたビルドだけで起きる。go-sqlite3 は sqlite_fts5 か fts5 のタグがなければ付けない", harmless},
			}},
		},
	},
	{
		"canvaskit-wasm 0.42.0 の標準ビルド",
		"25ebed8e60158c5854f8dc807b936daca21354f8bfb6a2231266b0a93812f301",
		"npm の 0.42.0 の gitHead が指す Skia の DEPS と modules/canvaskit/compile.sh。https://github.com/google/skia/tree/e2def78fa232884d4aedcf3ad92d4a0dd673b898",
		"2026-12-23",
		[]library{
			{"Skia", "マイルストーン 153 の e2def78", "https://github.com/google/skia/blob/e2def78fa232884d4aedcf3ad92d4a0dd673b898/include/core/SkMilestone.h", []vulnerability{
				{"Chrome 152 以降で直った 61 件（番号は #68 のコメント）", "56 件は、標準ビルドに入るソースを、このビルドより後のコミットで直している。5 件は、直したコミットが見つからない。アプリの描画で起きるかは分からない。外から来た画像は、WebKit が復号した画素だけを渡す（#28）", replaced},
				{"Chrome 156 以降で直った 18 件（番号は #68 のコメント）", "直したのは Graphite、Vulkan、Rust の ICC の処理だけで、標準ビルドに入らない", harmless},
			}},
			{"FreeType", "2.14.2 の後の 264b5fb", "https://chromium.googlesource.com/chromium/src/third_party/freetype2.git/+/264b5fbf5b912b39f98d038bf75d39be0a73f21b/include/freetype/freetype.h", []vulnerability{
				{"CVE-2026-50811", "可変書体の軸の値を読むと、範囲外を読む。利用者の Mac の書体も渡すが、可変書体は一覧から除いている（internal/infrastructure/fonts の excluded）", accepted},
				{"CVE-2026-95512", "CID 書体の読み込みだけで起きる。標準ビルドの ftmodule.h は、この処理を外している", harmless},
			}},
			{"Brotli", "1.0.9 の後の 6d03dfb", "https://skia.googlesource.com/external/github.com/google/brotli.git/+/6d03dfbedda1615c4cba1211f8d81735575209c8/c/common/version.h", []vulnerability{
				{"CVE-2026-111497", "悪用が確認されている（CISA の一覧に 2026-10-27 に載った）。1.0.10 で直った。細工した WOFF2 の書体で、範囲外に書き込む。利用者の Mac の書体も渡すが、OpenType と TrueType だけを通し、WOFF と WOFF2 は断る（frontend/render/fonts.ts の FONT_FILES）", accepted},
			}},
			{"libpng", "1.6.56", "https://skia.googlesource.com/third_party/libpng.git/+/d5515b5b8be3901aac04e5bd8bd5c89f287bcd33/png.h", []vulnerability{
				{"CVE-2026-34757", "png_get_PLTE などの結果を設定の関数に渡すと起きる。Skia は渡さない", harmless},
				{"CVE-2026-46675", "行を読まずに png_read_end を呼ぶと起きる。Skia は、対象外の png_process_data で読む", harmless},
			}},
			{"zlib（Chromium 版）", "1.3.0.1 の 646b7f5", "https://chromium.googlesource.com/chromium/src/third_party/zlib/+/646b7f569718921d7d4b5b8e22572ff6c76f2596/zlib.h", []vulnerability{
				{"CVE-2026-85091", "gz_write だけで起きる。wasm に、その処理のエラーの文がない", harmless},
				{"CVE-2026-27171", "crc32_combine64 だけで起きる。libpng は呼ばない", harmless},
				{"CVE-2023-45853、CVE-2026-22184", "付属の MiniZip と untgz だけにある。標準ビルドに入らない", harmless},
			}},
			{"zlib（FreeType の中の写し）", "1.3.1", "https://chromium.googlesource.com/chromium/src/third_party/freetype2.git/+/264b5fbf5b912b39f98d038bf75d39be0a73f21b/src/gzip/zlib.h", []vulnerability{
				{"CVE-2026-85091、CVE-2026-27171、CVE-2026-22184", "gz_write と付属の untgz は、写しにない。crc32_combine64 は写しにあるが、FreeType は呼ばない", harmless},
			}},
			{"HarfBuzz", "13.1.0 の 9cb1fee", "https://chromium.googlesource.com/external/github.com/harfbuzz/harfbuzz.git/+/9cb1fee51069b206effb4736e443b038d230789d/src/hb-version.h", []vulnerability{
				{"CVE-2026-113679、CVE-2026-113680", "HAVE_WASM を付けたビルドだけにある。標準ビルドは付けない", harmless},
				{"GHSA-q4gc-p4hh-3765", "文字列より後ろの位置を渡すと起きる。Skia が渡す位置は、文字列の長さを超えない", harmless},
				{"GHSA-r62p-jr5f-3mjm、OSV-2026-962", "書体を作り替える処理だけで起きる。Skia で呼ぶ PDF の書き出しは、標準ビルドに入らない", harmless},
			}},
			{"libjpeg-turbo", "3.1.0", "https://chromium.googlesource.com/chromium/deps/libjpeg_turbo.git/+/e14cbfaa85529d47f9f55b0f104a579c1061f9ad/README.chromium", nil},
			{"libwebp", "1.4.0", "https://chromium.googlesource.com/webm/libwebp.git/+/845d5476a866141ba35ac133f856fa62f0b7445f/NEWS", nil},
			{"ICU", "78.2", "https://chromium.googlesource.com/chromium/deps/icu.git/+/d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738/source/common/unicode/uvernum.h", nil},
			{"Wuffs", "0.3.3", "https://skia.googlesource.com/external/github.com/google/wuffs-mirror-release-c.git/+/e3f919ccfe3ef542cfc983a82146070258fb57f8/release/c/wuffs-v0.3.c", nil},
			{"musl（Emscripten 4.0.7 の C の標準ライブラリ）", "1.2.5", "https://github.com/emscripten-core/emscripten/blob/4.0.7/system/lib/libc/musl/VERSION", []vulnerability{
				{"CVE-2025-26519、CVE-2026-6042", "iconv だけで起きる。wasm に、iconv が使う文字コードの表がない", harmless},
				{"CVE-2026-40200", "約 700 万件を超える qsort だけで起きる。FreeType が並べるのは 65,535 件までである", harmless},
				{"CVE-2026-107891", "regcomp だけで起きる。Skia、FreeType、HarfBuzz のソースに呼び出しは見つからない", harmless},
			}},
		},
	},
}

type artifact struct {
	place, sum string
}

func TestBundledLibrariesAreListed(t *testing.T) {
	for _, problem := range compareBundles(findBundles(t, ".."), bundles) {
		t.Error(problem)
	}
}

func TestUnlistedLibrariesAreReported(t *testing.T) {
	const wasm = "\x00asm\x01\x00\x00\x00"
	sources := map[string]string{
		"cmd/app/main.go":                "package main\n\nimport (\n\t_ \"aigaki/frontend\"\n\t_ \"aigaki/internal/brew\"\n\t_ \"aigaki/internal/duck\"\n\t_ \"aigaki/internal/onnx\"\n\t_ \"aigaki/internal/opus\"\n\t_ \"aigaki/internal/system\"\n\t_ \"aigaki/internal/webp\"\n\t_ \"aigaki/internal/yoga\"\n)\n\nfunc main() {}\n",
		"frontend/embed.go":              "package frontend\n\nimport \"embed\"\n\n//go:embed all:dist\nvar Assets embed.FS\n",
		"frontend/dist/webp.js":          "const name = 'webp.wasm'",
		"frontend/dist/webp.wasm":        wasm + "libwebp 1.1.0",
		"frontend/dist/yoga.js":          "const yoga = 'data:application/octet-stream;base64,AGFzbQEAAAB5b2dh'",
		"internal/webp/webp.go":          "package webp\n\nimport \"C\"\n",
		"internal/webp/webp.c":           "#include \"libwebp/encode.c\"\n",
		"internal/webp/libwebp/encode.c": "int version = 0x010100;\n",
		"internal/yoga/yoga.go":          "package yoga\n\nimport \"C\"\n",
		"internal/yoga/yoga.cc":          "int yoga;\n",
		"internal/brew/brew.go":          "package brew\n\n// #cgo LDFLAGS: -L${SRCDIR}/../../third_party/lib -lduckdb\nimport \"C\"\n",
		"internal/duck/duck.go":          "package duck\n\n// #cgo LDFLAGS: -L${SRCDIR} -lduckdb\nimport \"C\"\n",
		"internal/onnx/onnx.go":          "package onnx\n\n// #cgo LDFLAGS: ${SRCDIR}/libonnx.a\nimport \"C\"\n",
		"internal/opus/opus.go":          "package opus\n\n// #cgo pkg-config: opus\nimport \"C\"\n",
		"internal/system/system.go":      "package system\n\n// #cgo LDFLAGS: -lz\nimport \"C\"\n",
	}
	found := findBundles(t, module(t, sources))
	var places, unknowable []string
	for _, a := range found {
		places = append(places, a.place)
		if a.sum == outside {
			unknowable = append(unknowable, a.place)
		}
	}
	slices.Sort(places)
	slices.Sort(unknowable)
	if want := []string{"aigaki/frontend の dist/webp.wasm", "aigaki/frontend の dist/yoga.js", "aigaki/internal/brew", "aigaki/internal/duck", "aigaki/internal/onnx", "aigaki/internal/opus", "aigaki/internal/webp", "aigaki/internal/yoga"}; !slices.Equal(places, want) {
		t.Fatalf("見つけたもの = %q, want %q", places, want)
	}

	if want := []string{"aigaki/internal/brew", "aigaki/internal/opus"}; !slices.Equal(unknowable, want) {
		t.Errorf("フォルダの外にあると見なしたもの = %q, want %q", unknowable, want)
	}

	sources["internal/webp/libwebp/encode.c"] = "int version = 0x010600;\n"
	var changed []string
	for _, a := range findBundles(t, module(t, sources)) {
		if !slices.Contains(found, a) {
			changed = append(changed, a.place)
		}
	}
	if !slices.Equal(changed, []string{"aigaki/internal/webp"}) {
		t.Errorf("中の libwebp のソースだけを替えた後に、中身が変わったと見なしたもの = %q", changed)
	}

	libpng := library{name: "libpng", version: "1.6.56", source: "png.h"}
	problems := compareBundles([]artifact{{"a.wasm", "a"}, {"b.wasm", "b"}, {"c.wasm", "c"}, {"brew", outside}}, []bundle{
		{name: "A", sum: "a", libraries: []library{libpng, {name: "zlib", version: unknown, source: "zlib.h"}, {name: "ICU", source: "uvernum.h"}, {name: "Wuffs", version: "0.3.3"}, {name: "musl", version: "1.2.5", source: unknown}}},
		{name: "B", sum: "b"},
		{name: "brew", sum: outside, libraries: []library{libpng}},
		{name: "D", sum: "d", libraries: []library{libpng}},
	})
	if want := []string{
		"c.wasm は、C か C++ のライブラリを含むおそれがあるが、一覧にない（SHA-256: c）",
		"brew の C か C++ のライブラリは、パッケージのフォルダの外にあり、中身を確かめられない",
		"A の zlib の版か出典が不明なので、既知の脆弱性を調べられない",
		"A の ICU の版か出典が不明なので、既知の脆弱性を調べられない",
		"A の Wuffs の版か出典が不明なので、既知の脆弱性を調べられない",
		"A の musl の版か出典が不明なので、既知の脆弱性を調べられない",
		"一覧の「B」に、中のライブラリが書かれていない",
		"一覧の「D」（SHA-256: d）は、もうアプリに入っていない",
		bundleFix,
	}; !slices.Equal(problems, want) {
		t.Errorf("一覧と比べた結果 = %q, want %q", problems, want)
	}
	if problems := compareBundles([]artifact{{"a.wasm", "a"}}, []bundle{{name: "A", sum: "a", libraries: []library{libpng}}}); problems != nil {
		t.Errorf("一覧と同じなのに止めた: %q", problems)
	}
}

func compareBundles(found []artifact, listed []bundle) []string {
	var problems []string
	for _, a := range found {
		if a.sum == outside {
			problems = append(problems, fmt.Sprintf("%s の C か C++ のライブラリは、%s", a.place, outside))
		} else if !slices.ContainsFunc(listed, func(b bundle) bool { return b.sum == a.sum }) {
			problems = append(problems, fmt.Sprintf("%s は、C か C++ のライブラリを含むおそれがあるが、一覧にない（SHA-256: %s）", a.place, a.sum))
		}
	}
	for _, b := range listed {
		if len(b.libraries) == 0 {
			problems = append(problems, fmt.Sprintf("一覧の「%s」に、中のライブラリが書かれていない", b.name))
		}
		for _, l := range b.libraries {
			if l.version == "" || l.version == unknown || l.source == "" || l.source == unknown {
				problems = append(problems, fmt.Sprintf("%s の %s の版か出典が不明なので、既知の脆弱性を調べられない", b.name, l.name))
			}
		}
		if !slices.ContainsFunc(found, func(a artifact) bool { return a.sum == b.sum }) {
			problems = append(problems, fmt.Sprintf("一覧の「%s」（SHA-256: %s）は、もうアプリに入っていない", b.name, b.sum))
		}
	}
	if problems != nil {
		problems = append(problems, bundleFix)
	}
	return problems
}

var wasmCode = regexp.MustCompile(`(?s)^\x00asm.*|AGFzbQEAAA[0-9A-Za-z+/]*=*`)

func findBundles(t *testing.T, dir string) []artifact {
	t.Helper()
	// go test は、テストが開いたファイルとフォルダだけをキャッシュの判定に使い、go list が読むものは見ない。
	if _, err := os.ReadFile(filepath.Join(dir, "go.mod")); err != nil {
		t.Fatal(err)
	}
	var found []artifact
	for _, p := range list(t, dir, []string{"-tags=production", "-deps", "./cmd/app"}) {
		if p.Standard {
			continue
		}
		if _, err := os.ReadDir(p.Dir); err != nil {
			t.Fatal(err)
		}
		if p.linksC() {
			found = append(found, artifact{p.ImportPath, p.sumOfC(t)})
		}
		for _, name := range p.EmbedFiles {
			content, err := os.ReadFile(filepath.Join(p.Dir, name))
			if err != nil {
				t.Fatal(err)
			}
			for _, wasm := range wasmCode.FindAll(content, -1) {
				found = append(found, artifact{p.ImportPath + " の " + name, fmt.Sprintf("%x", sha256.Sum256(wasm))})
			}
		}
	}
	return found
}

func (p listed) linksC() bool {
	return len(p.CFiles)+len(p.CXXFiles)+len(p.CgoPkgConfig) > 0 || slices.ContainsFunc(p.CgoLDFLAGS, namesLibrary)
}

func namesLibrary(flag string) bool {
	return strings.HasPrefix(flag, "-L") || strings.HasSuffix(flag, ".a")
}

func (p listed) sumOfC(t *testing.T) string {
	t.Helper()
	if len(p.CgoPkgConfig) > 0 || slices.ContainsFunc(p.CgoLDFLAGS, func(flag string) bool {
		inside, err := filepath.Rel(p.Dir, strings.TrimPrefix(flag, "-L"))
		return namesLibrary(flag) && (err != nil || !filepath.IsLocal(inside))
	}) {
		return outside
	}
	sum := sha256.New()
	err := filepath.WalkDir(p.Dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || filepath.Ext(path) == ".go" {
			return err
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		name, err := filepath.Rel(p.Dir, path)
		fmt.Fprintf(sum, "%s %x\n", name, sha256.Sum256(content))
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return fmt.Sprintf("%x", sum.Sum(nil))
}
