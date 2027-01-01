import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("部品をキャンバスの外で離したら、置かない", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  assert.match(
    source,
    /if \(!page \|\| !view \|\| !host\.current!\.contains\(window\.document\.elementFromPoint\(at\.clientX, at\.clientY\)\)\) return;\n    placeNew\(droppedInstance\(/,
    "部品の行がカーソルを捕まえているので、離した所がキャンバスの外でも、行に離した知らせが届く。直し方: 離した所にある要素が、キャンバスの中のときだけ、droppedInstance の結果を置く",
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
    lines("Canvas.tsx", /.*(?:holdersOf\(|\bdraggedRects\(|\bshown = |holders=).*/g),
    [
      "return after(draggedRects(press, written, pieces, travel, after));",
      "const shown = useMemo(() => (document === written ? pieces : piecesOf(document, shownPage)), [document, written, pieces, shownPage]);",
      "const holders = useMemo(() => holdersOf(press, shown), [press, shown]);",
      "holders={holders}",
    ],
    "描いている文書を、離したときと違う計算で作るか、動かす前の一覧から求めると、囲んだ所と、離した後に入る所が違う。直し方: draggedRects に、ガイドに合わせた travel を渡し、holdersOf に、描いている文書（document）の一覧の shown を渡す",
  );
});

test("キャンバスは、描画先を閉じたときの倍率と位置を、次に開く描画先へ渡す", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  assert.deepEqual(
    source.match(/.*\bkept\b.*/g)?.map((line) => line.trim()),
    ["const kept = useRef<Kept>(undefined);", "kept: kept.current,", "kept.current = opened?.close() ?? kept.current;"],
    "プレビューから戻ると、動かしていないページの倍率と位置が変わる。直し方: close の返す倍率と位置を持ち、次の openStage に渡す",
  );
});

test("離すと入る所の枠を、囲む所の外側に、青で引く", () => {
  assert.match(
    readFileSync(join(import.meta.dirname, "../../app.css"), "utf8"),
    /^\.holder \{\n {2}outline: 2px solid var\(--accent\);\n\}/m,
    "選んだ要素の枠と重なるか、見分けられない。直し方: app.css の .holder の枠を、border ではなく outline で、囲む所の外側に引く",
  );
});

test("離したら、ドラッグを終えて、囲む枠を消す", () => {
  assert.match(
    readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8"),
    /\bfinish = \([^]*?\n {4}setHeld\(undefined\);\n {4}const released = release\(/,
    "離した後もドラッグが残り、枠が出たままになる。直し方: Canvas.tsx の finish で、release を呼ぶ前に setHeld(undefined) を呼ぶ",
  );
});

test("登録した原本と、ロック中か非表示の原本は、全体が見える所まで表示を動かす。貼り付けた要素は、1 つも見えていないときだけ、ページの全体を出す", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  assert.match(
    source,
    /const \[at\] = whole === undefined \? \[\] : outlinesOf\(document, piecesOf\(uncovered\(document, whole\), shownPage\), \[whole\], false\);\n    if \(at\) stage\?\.bring\(at\);\n    else if \(view && isOutOfView\(outlines, view, host\.current!\)\) stage\?\.fit\(\);/,
    "登録した原本が、画面の端で切れたままになるか、貼り付けたときの表示まで動く。直し方: reveal に渡された要素の枠だけを stage.bring へ渡し、渡されなければ、これまでどおり stage.fit を使う",
  );
});
