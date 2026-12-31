import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
const preview = read("PreviewScreen.tsx");
const editor = read("../editor/EditorScreen.tsx");
const linesWith = (source: string, word: RegExp) => source.split("\n").filter((line) => word.test(line)).map((line) => line.trim());

test("「読み込む」を押すまで、固定した版だけを動かす。届いた版は、番号が違うときに知らせるのにだけ使う", () => {
  assert.deepEqual(
    linesWith(preview, /\b(latest|setWanted)\b/).slice(2),
    ["const [wanted, setWanted] = useState(latest);", "{latest.revision !== wanted.revision && (", '<button type="button" className="button quiet" onClick={() => setWanted(latest)}>'],
    "押す前に、AI が変えたデザインに替わる。直し方: PreviewScreen.tsx では、wanted だけを描く",
  );
});

test("読み込んだ版に画面が 1 つもなければ、プレビューを終わる", () => {
  assert.match(preview, /if \(first === undefined\) onEnd\(\);/);
});

test("ダイアログが出ている間の Escape では、プレビューを終わらない", () => {
  assert.match(preview, /if \(covered \|\| !endsPreview\(event\)\) return;/);
  assert.match(editor, /<PreviewScreen [^\n]* covered=\{covered \|\| !!refused\}/);
});

test("「視差効果を減らす」を入れていても、設定した見せ方で動かす", () => {
  assert.match(preview, /useLayoutEffect\(\(\) => \{\n    if \(!move\) return;/);
});

test("プレビューは、文書を変える窓口を呼ばない", () => {
  const sources = readdirSync(import.meta.dirname).filter((name) => !name.includes(".test."));
  const outside = sources.flatMap((name) => [...read(name).matchAll(/from "([^"]+)"/g)].map(([, from]) => from!)).filter((from) => /sync|bindings|wails/.test(from));
  assert.deepEqual(outside, ["../sync/commands.ts", "../sync/RefreshFailed.tsx"], "プレビューで文書が変わる。直し方: frontend/preview/ から、文書を変える処理を読み込まない");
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
