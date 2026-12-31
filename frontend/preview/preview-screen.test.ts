import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
const preview = read("PreviewScreen.tsx");
const stage = read("Stage.tsx");
const layer = read("Layer.tsx");
const editor = read("../editor/EditorScreen.tsx");
const linesWith = (source: string, word: RegExp) => source.split("\n").filter((line) => word.test(line)).map((line) => line.trim());

test("「読み込む」を押すまで、固定した版だけを動かす。届いた版は、番号が違うときに知らせるのにだけ使う", () => {
  assert.deepEqual(
    linesWith(preview, /\b(latest|setWanted)\b/).slice(2),
    ["const [wanted, setWanted] = useState(latest);", "{latest.revision !== wanted.revision && (", '<button type="button" className="button quiet" onClick={() => setWanted(latest)}>'],
    "押す前に、AI が変えたデザインに替わる。直し方: PreviewScreen.tsx では、wanted だけを描く",
  );
  assert.ok(preview.includes("<>\n              AIがデザインを更新しました\n"));
  assert.deepEqual(linesWith(editor, /<PreviewScreen\b/), ["{playing && loaded && <PreviewScreen latest={loaded} start={playing} covered={covered || !!refused} onEnd={() => setPlaying(undefined)} />}"]);
});

test("読み込んだ版に画面が 1 つもなければ、プレビューを終わる", () => {
  assert.match(preview, /if \(first === undefined\) return onEnd\(\);/);
});

test("ダイアログが出ている間の Escape では、プレビューを終わらない", () => {
  assert.match(preview, /if \(covered \|\| !endsPreview\(event\)\) return;/);
  assert.match(editor, /<PreviewScreen [^\n]* covered=\{covered \|\| !!refused\}/);
});

test("始めるのは、選んだ要素の画面から、打ちかけの値と前の変更が確定した後にする", () => {
  assert.match(editor, /const startsFrom = file && page && startOf\(file\.document, page, selected\[0\]\);/);
  assert.match(editor, /const play = \(start: string\) => \{\n    leave\(\);\n    edits\.whenSettled\(\(\) => setPlaying\(start\)\)\.catch\(ignore\);\n  \};/);
});

test("ボタン、押すこと、ホイール、動きの終わり、描けた知らせを、状態を次へ進める処理へつなぎ、進んだ状態を描く", () => {
  const wired = {
    最初から: "onClick={() => step(restarted)}>\n            最初から\n",
    終了: "onClick={onEnd}>\n            終了\n",
    もう一度読み込む: "onRetry={() => setAttempt(attempt + 1)}",
    作り直す: "<Stage key={attempt} ",
    読み込んだ版: "setPlaying((now) => reloaded(now ?? begun(document, start), document, first));",
    置いた部品とほかのページの書体: "opened(await laidOutWithFonts(engine, wanted.document, true))",
    押し始め: "const id = pressedAt(event);\n    step((now) => pressed(now, id));",
    離す: "const id = pressedAt(event);\n    if (released(playing, id) !== playing) freeze();\n    step((now) => released(now, id));",
    押した所: "onPointerDown={press} onClick={release}>",
    ホイール: "step((now) => wheeled(now, event, zoom, (direction) => scrollersAt(document, screen, now.scrolled[front], pointed, direction)));",
    送った後の絵: "useMemo(() => scrolledTo(document, screen, scrolled), [document, screen, scrolled]);",
    動きの終わり: "coming.onfinish = () => onArrived(motion);",
    着いた知らせ: "onArrived={(motion) => step((now) => arrived(now, motion))}",
    前の画面の大きさ: "placed(shown, room, motion && oldSize);",
    描けた画面: "onReady: ([screen]) => screen && onDrawn(screen.id)",
    描けた知らせ: "onDrawn={(id) => step((now) => drew(now, id))}",
    遅い画像: "if (waiting) return whenSlow(() => step((now) => drew(now, frontOf(now))));",
    終わるときの片付け: "return made.close;",
    描けるまで隠す: '<div className="screen" style={{ visibility: waiting ? "hidden" : undefined }}>\n      <div ref={host}',
  };
  for (const [name, source] of Object.entries(wired)) assert.ok((preview + stage + layer).includes(source), name);
});

test("描く準備か、文書の用意ができないか、描画先を失ったら、知らせる", () => {
  assert.match(preview, /\n      \(\) => setFailed\(true\),\n/);
  assert.match(preview, / onFailure=\{setFailed\} /);
  assert.match(stage, /\n        onFailure=\{onFailure\}\n/);
  assert.match(layer, / onFailure, onReady: /);
});

test("「視差効果を減らす」を入れていても、設定した見せ方で動かす", () => {
  assert.match(stage, /useLayoutEffect\(\(\) => \{\n    if \(!motion \|\| waiting\) return;\n    const \{ old, timing \} = motionOf\(motion\);\n.*\.animate\(old, timing\);\n/);
  assert.match(stage, /\n        motion=\{waiting \? undefined : motion\}\n/);
  assert.match(layer, /useLayoutEffect\(\(\) => \{\n    if \(!motion\) return;\n    const \{ next, timing \} = motionOf\(motion\);\n.*\.animate\(next, timing\);\n/);
});

test("プレビューは、文書を変える窓口を呼ばない", () => {
  const reached = new Set(["PreviewScreen.tsx"]);
  for (const path of reached) {
    for (const [, from] of read(path).matchAll(/\b(?:from|import)\s*\(?\s*["'](\.[^"']+\.tsx?)["']/g)) reached.add(join(dirname(path), from!));
  }
  assert.ok(reached.has("../sync/commands.ts") && reached.has("../render/paragraph.ts"), "読み込み先をたどれていない");
  assert.ok(!reached.has("../sync/documents.ts"), "プレビューで文書が変わる。直し方: PreviewScreen.tsx から、間のファイルを通しても、sync/documents.ts を読み込まない");
  assert.match(preview, /\ntype PreviewScreenProps = \{ latest: Snapshot; start: string; covered: boolean; onEnd: \(\) => void \};\n/);
});

test("プレビューの間、編集画面は消さずに隠す。保存は効く。ページに画面がなければ、始めるボタンを押せない", () => {
  for (const line of ['<Activity mode={playing ? "hidden" : "visible"}>', 'if (command === "saveAs") {', 'if (command === "save" && (!covered || refused)) {']) assert.ok(linesWith(editor, /./).includes(line), line);
  assert.match(editor, /disabled=\{!startsFrom\}/);
});

test("ウィンドウの幅が 900 以下なら、始めるボタンは印だけにする。AI接続の札は、入る所で切る", () => {
  const styles = read("../app.css");
  assert.match(styles, /@media \(max-width: 900px\) \{\n  \.play span \{\n    display: none;/);
  assert.match(styles, /\n\.header \.access \{\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;/);
});

test("動いている絵を、枠の外にも、ヘッダーの上にも出さない", () => {
  const styles = read("../app.css");
  assert.match(styles, /\n\.preview > \.editor \{\n  overflow: hidden;\n\}/);
  assert.match(styles, /\n\.screens \{\n  position: absolute;\n  display: grid;\n  overflow: hidden;\n/);
});
