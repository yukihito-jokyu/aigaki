import assert from "node:assert/strict";
import { test } from "node:test";
import { type Option, seeking } from "./choosing.ts";

const row = (name: string, disabled = false): Option => ({ value: name, name, disabled });
const rows = [row("読み込み中", true), row("Avenir"), row("Hei"), row("Heiti", true), row("Helvetica"), row("Hiragino Sans"), row("Hiragino Serif"), row("読み込み中", true)];

function type(...keys: [key: string, now: number][]): (number | undefined)[] {
  const seek = seeking();
  let at = 1;
  return keys.map(([key, now]) => {
    const to = seek(rows, at, key, now);
    at = to ?? at;
    return to;
  });
}

test("上下のキーは、選べる行だけを移り、端で止まる", () => {
  const seek = seeking();
  assert.deepEqual([1, 2, 4, 5, 6].map((at) => seek(rows, at, "ArrowDown", 0)), [2, 4, 5, 6, 6]);
  assert.deepEqual([1, 2, 4, 5, 6].map((at) => seek(rows, at, "ArrowUp", 0)), [1, 1, 2, 4, 5]);
});

test("続けて打った文字で始まる、選べる行に移る", () => {
  assert.deepEqual(type(["h", 0], ["e", 300], ["l", 600]), [2, 2, 4]);
  assert.deepEqual(type(["H", 0], ["I", 300]), [2, 5], "大文字");
  assert.deepEqual(type(["読", 0]), [1], "選べない行");
  assert.deepEqual(type(["h", 0], ["z", 300]), [2, 2], "合う行がない");
});

test("1 秒空けると、打った文字を最初から数え直す", () => {
  assert.deepEqual(type(["h", 0], ["a", 999]), [2, 2]);
  assert.deepEqual(type(["h", 0], ["a", 1000]), [2, 1]);
  assert.deepEqual(type(["h", 100], ["i", 1000], ["a", 1900]), [2, 5, 5], "最後の文字から数える");
});

test("Enter と、文字の途中でない空白は、いまの行を選ぶ", () => {
  assert.deepEqual(type(["Enter", 0]), [undefined]);
  assert.deepEqual(type([" ", 0]), [undefined]);
  assert.deepEqual(type(["h", 0], ["Enter", 100]), [2, undefined]);
  assert.deepEqual(type(["h", 0], [" ", 1000]), [2, undefined]);
  assert.deepEqual(type(..."hiragino se".split("").map((key, index): [string, number] => [key, index * 100])).at(-1), 6, "名前の中の空白");
});

test("ほかのキーでは移らず、打っている途中の文字も変えない", () => {
  assert.deepEqual(type(["Backspace", 0], ["Shift", 0], ["F5", 0]), [1, 1, 1]);
  assert.deepEqual(type(["h", 0], ["Shift", 100], ["i", 200]), [2, 2, 5]);
});
