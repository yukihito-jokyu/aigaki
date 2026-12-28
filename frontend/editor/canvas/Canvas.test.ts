import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("部品をキャンバスの外で離したら、置かない", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  assert.match(
    source,
    /if \(!page \|\| !view \|\| !host\.current!\.contains\(window\.document\.elementFromPoint\(at\.clientX, at\.clientY\)\)\) return;\n    const dropped = droppedInstance\(/,
    "部品の行がカーソルを捕まえているので、離した所がキャンバスの外でも、行に離した知らせが届く。直し方: 離した所にある要素が、キャンバスの中のときだけ、droppedInstance の結果を置く",
  );
});

test("部品を原本の中で離したら、仮に置かず、Go にだけ送る", () => {
  assert.match(
    readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8"),
    /if \(page\.component === undefined\) placeNew\(dropped\);\n    else onPlace\(/,
    "原本の中に同じ部品を仮に置くと、配置の計算が、自分の中を終わりなくたどる。直し方: 原本を出しているときは、placeNew を通さない",
  );
});

test("ページを替えたら、キャンバスの大きさを測り直してから出す", () => {
  assert.match(
    readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8"),
    /useLayoutEffect\(\(\) => stage\?\.measure\(\), \[stage, pageId\]\);\n  useLayoutEffect\(\(\) => stage\?\.show\(/,
    "原本を出すと、上に帯が入って、キャンバスが低くなる。大きさの変更の知らせは後から届くので、前の高さで全体を合わせてしまう。直し方: 測り直しを、show の前に置く",
  );
});

test("Canvas.tsx のダブルクリックの処理は、カーソルの下が canvas のときだけ受け付ける", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  const [, handler] = source.match(/onDoubleClick=\{(\w+)\}/) ?? [];
  const [, guard] = source.match(new RegExp(`const ${handler} = \\(event: MouseEvent\\) => \\{\\n(.*)\\n`)) ?? [];
  assert.match(
    guard ?? "",
    /\|\| !\(window\.document\.elementFromPoint\(event\.clientX, event\.clientY\) instanceof HTMLCanvasElement\)\) return;$/,
    "カーソルを外側の要素が捕まえるので、dblclick の届く要素は WebKit の版で変わる。届いた要素で決めると、文字の書き直しが始まらないか、キャンバスの外で離しても始まる。直し方: onDoubleClick に渡す関数の 1 行目で、カーソルの下が canvas でなければ return する",
  );
});

test("キャンバスは、いま描いている文書の一覧から、離すと入る所を求めて囲む", () => {
  const lines = (path: string, about: RegExp) => readFileSync(join(import.meta.dirname, path), "utf8").match(about)?.map((line) => line.trim());
  assert.deepEqual(lines("../tools/Frames.tsx", /.*\bholders?\b.*/g)?.slice(-2), ["{holders.map((holder) => (", '<div key={holder.id} className="holder" style={place(holder)} />']);
  assert.deepEqual(
    lines("Canvas.tsx", /.*(?:holdersOf\(|\bshown = |holders=).*/g),
    [
      "const shown = useMemo(() => (document === written ? pieces : piecesOf(document, shownPage)), [document, written, pieces, shownPage]);",
      "const holders = useMemo(() => holdersOf(press, shown), [press, shown]);",
      "holders={holders}",
    ],
    "動かす前の一覧から求めると、いまの入れ物を囲み、離した後に入る所と違う。直し方: holdersOf に、描いている文書（document）の一覧の shown を渡す",
  );
  assert.match(
    readFileSync(join(import.meta.dirname, "../../app.css"), "utf8"),
    /^\.holder \{\n {2}outline: 2px solid var\(--accent\);\n\}/m,
    "選んだ要素の枠と重なるか、見分けられない。直し方: app.css の .holder の枠を、border ではなく outline で、囲む所の外側に引く",
  );
});

test("ドラッグの途中に修飾キーを押しても、離すと入る所と囲む所を変えない", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  const dragging = source.slice(source.indexOf("  const move = "), source.indexOf("  const editAt = "));
  assert.match(dragging, /\bcursorTo\(held[^]*\brelease\(/);
  assert.doesNotMatch(dragging, /\b(?:meta|alt|ctrl|shift)Key\b/, "動かすときか離すときの片方だけでキーを見ると、囲んだ所と、離して入る所が違う。直し方: キーで入る所を変えるなら、両方が使う press に入れて、editing.md の「離すと入る所を囲む」も変える");
});
