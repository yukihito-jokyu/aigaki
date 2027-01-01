import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const styles = readFileSync(join(import.meta.dirname, "../app.css"), "utf8");

const declares = (wanted: readonly (readonly [selector: string, declaration: string, otherwise: string])[]) => {
  for (const [selector, declaration, otherwise] of wanted) {
    const style = styles.split(`\n${selector} {\n`)[1]?.split("}")[0] ?? "";
    assert.ok(style.split("\n").includes(`  ${declaration}`), `${otherwise}。直し方: frontend/app.css の ${selector} に ${declaration} を書く`);
  }
};

test("低いウィンドウでも、編集画面の全体は伸びず、右の欄だけがスクロールする", () => {
  declares([
    [".workspace", "min-height: 0;", "右の欄の設定が多いと、画面全体が縦に伸び、右下の倍率の欄がウィンドウの外に隠れる"],
    [".panel", "overflow-y: auto;", "右の欄の下の設定が、ウィンドウの外に出て、変えられない"],
    [".panel > *", "max-width: 255px;", "カーソルを重ねて太くなったスクロールバーが、右の欄の設定に重なる"],
    [".panel", "padding-right: 2px;", "Mac の「スクロールバーを表示」が「常に表示」のとき、右の欄の設定が縮み、「大きさ」の 100 が「1…」になる"],
  ]);
});

test("ファイルの名前が長くても、保存の状態を折らない", () => {
  declares([[".save-state", "flex: none;", "名前が長いと、「保存済み」が縦に折れる"]]);
});

test("小さいウィンドウでも、倍率の欄の字を折らず、キャンバスの中に収める", () => {
  assert.match(
    styles,
    /\n\.zoom > \* \{[^}]*\}\n\n@media \(max-width: 800px\) \{\n {2}\.zoom > \* \{\n {4}padding: 0 8px;/,
    "「等倍」と「全体」が 2 行に折れ、下の字が倍率の欄の外に出る。直し方: frontend/app.css の .zoom > * のすぐ後ろに、@media (max-width: 800px) で .zoom > * の padding: 0 8px; を書く",
  );
});

test("確認に出すページや文字が多くても、枠の中だけがスクロールする", () => {
  declares([
    [".times", "max-height: 40vh;", "枠が伸びて、答えのボタンがウィンドウの外に出る"],
    [".times", "overflow: auto;", "枠に入りきらないページや文字が、ボタンに重なる"],
  ]);
});
