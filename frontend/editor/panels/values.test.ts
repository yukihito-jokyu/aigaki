import assert from "node:assert/strict";
import { test } from "node:test";
import { hexOf, readLength, readName, withHex } from "./values.ts";

test("大きさは、0 以上の数だけを受け付け、全角の数字も読む", () => {
  const accepted = { "390": 390, "0": 0, " 12.5 ": 12.5, "８４４": 844, "１２．５": 12.5 };
  for (const [text, length] of Object.entries(accepted)) assert.equal(readLength(text), length, text);
  for (const text of ["", " ", "-1", "abc", "390px", "1e3", "0x10", "NaN", "Infinity", "1.2.3", "9".repeat(400)]) {
    assert.equal(readLength(text), undefined, text);
  }
});

test("空白だけの名前は受け付けない", () => {
  for (const text of ["", " ", "　"]) assert.equal(readName(text), undefined, JSON.stringify(text));
  assert.equal(readName("詳細 画面"), "詳細 画面");
});

test("色は、選んだ値のとおりに変わり、透明度は変わらない", () => {
  assert.deepEqual(withHex("#0a6c96"), { r: 10, g: 108, b: 150, a: 255 });
  assert.deepEqual(withHex("#ff0001", { r: 1, g: 2, b: 3, a: 4 }), { r: 255, g: 0, b: 1, a: 4 });
  assert.equal(hexOf({ r: 10, g: 108, b: 150, a: 4 }), "#0a6c96");
});
