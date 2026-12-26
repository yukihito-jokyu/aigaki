import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { createEngine } from "../../render/painter.ts";
import { layOut, linesOf } from "../../render/paragraph.ts";
import { converting, ENDING_KEYS, leansBack, moveOf } from "./caret.ts";

const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(await CanvasKitInit(), new Uint8Array(font).buffer, async () => undefined);

const key = (key: string, more: Partial<KeyboardEvent> = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, isComposing: false, keyCode: 0, ...more });

function moves(text: string, width: number) {
  const letters = { text, font: "", fontSize: 20, lineHeight: 30, align: "", autoWidth: false } as const;
  const lines = linesOf(engine, layOut(engine, letters, width), text);
  return (pressed: Parameters<typeof moveOf>[0], at: number, upstream = false, goal?: number) => {
    const move = moveOf(pressed, lines, { at, upstream }, goal, text.length);
    return move && [move.at, move.upstream];
  };
}

test("変換中のキーでは、編集の操作をしない。変換を確定した直後に届く Enter も同じに扱う", () => {
  assert.equal(converting(key("Enter", { isComposing: true })), true);
  assert.equal(converting(key("Enter", { keyCode: 229 })), true);
  assert.equal(converting(key("Enter", { keyCode: 13 })), false);
});

test("変換していないときに編集を終えるキーは、Escape だけである", () => {
  assert.deepEqual(ENDING_KEYS, ["Escape"]);
});

test("上下の矢印は、折り返した行も 1 行として動く。端の行では、文字の始まりと終わりへ動く", () => {
  const move = moves("あいうえおかき", 60);
  assert.deepEqual(move(key("ArrowDown"), 1), [4, false]);
  assert.deepEqual(move(key("ArrowUp"), 4), [1, false]);
  assert.deepEqual(move(key("ArrowUp"), 1), [0, false]);
  assert.deepEqual(move(key("ArrowDown"), 6), [7, false]);
});

test("上下に続けて動くと、短い行を通っても、はじめの横の位置に戻る", () => {
  const move = moves("あいう\nえ\nかきく", 200);
  assert.deepEqual(move(key("ArrowDown"), 3), [5, true]);
  assert.deepEqual(move(key("ArrowDown"), 5, false, 60), [9, true]);
});

test("⌘ と左右の矢印は、見えている行の端へ動く。折り返した行の終わりでは、次の行に移らない", () => {
  const move = moves("あいうえお", 60);
  assert.deepEqual(move(key("ArrowRight", { metaKey: true }), 1), [3, true]);
  assert.deepEqual(move(key("ArrowLeft", { metaKey: true }), 4), [3, false]);
  assert.deepEqual(move(key("ArrowLeft", { metaKey: true }), 3, true), [0, false]);
});

test("折り返した所のカーソルは、打つと前の行の終わりに、前方削除と矢印では次の行の始まりにある", () => {
  const before = { text: "あいうえお", focus: 3, upstream: false };
  assert.equal(leansBack({ ...before, focus: 2 }, { text: "あいかうえお", focus: 3 }), true, "打つ");
  assert.equal(leansBack(before, { text: "あいうお", focus: 3 }), false, "前方削除");
  assert.equal(leansBack({ ...before, focus: 2, upstream: true }, { text: "あいうえお", focus: 3 }), false, "矢印");
  assert.equal(leansBack({ ...before, upstream: true }, { text: "あいうえお", focus: 3 }), true, "動かない");
});

test("ほかの矢印は、入力欄に任せる", () => {
  const move = moves("あいうえお", 60);
  for (const pressed of [key("ArrowLeft"), key("ArrowRight"), key("ArrowUp", { altKey: true }), key("ArrowDown", { ctrlKey: true }), key("ArrowUp", { metaKey: true }), key("a")])
    assert.equal(move(pressed, 2), undefined, JSON.stringify(pressed));
});
