import assert from "node:assert/strict";
import { test } from "node:test";
import { type Hsv, hexFrom, hsvOf, readHex, recall, shownHex } from "./color.ts";

const hue = (hex: string, last: Hsv) => recall(last, hex).h;

test("色合い、鮮やかさ、明るさは、よく知られた色の値と一致する", () => {
  const known: [string, number, number, number][] = [
    ["#ff0000", 0, 1, 1],
    ["#ffff00", 60, 1, 1],
    ["#00ff00", 120, 1, 1],
    ["#00ffff", 180, 1, 1],
    ["#0000ff", 240, 1, 1],
    ["#ff00ff", 300, 1, 1],
    ["#000000", 0, 0, 0],
    ["#ffffff", 0, 0, 1],
    ["#804040", 0, 0.5, 128 / 255],
  ];
  for (const [hex, h, s, v] of known) {
    assert.deepEqual(hsvOf(hex), { h, s, v }, hex);
    assert.equal(hexFrom({ h, s, v }), hex);
  }
  assert.equal(hexFrom({ h: 360, s: 1, v: 1 }), "#ff0000");
});

test("16 進の値は、往復しても変わらない", () => {
  const parts = [0, 1, 2, 3, 63, 64, 100, 127, 128, 129, 200, 253, 254, 255].map((part) => part.toString(16).padStart(2, "0"));
  for (const r of parts) for (const g of parts) for (const b of parts) assert.equal(hexFrom(hsvOf(`#${r}${g}${b}`)), `#${r}${g}${b}`);
});

test("黒、白、灰色になっても、選んでいた色合いを保つ", () => {
  const blue = hsvOf("#2f62d9");
  for (const hex of ["#000000", "#ffffff", "#808080"]) assert.equal(hue(hex, blue), blue.h, hex);
  assert.equal(recall(blue, "#000000").s, blue.s);
  assert.equal(recall(blue, "#ffffff").s, 0);
});

test("選んだ位置は、同じ色の間は変えず、ほかの色になったらその色の位置に移る", () => {
  const right = { h: 360, s: 0.501, v: 0.7 };
  assert.equal(recall(right, hexFrom(right)), right);
  assert.deepEqual(recall(right, "#00ff00"), { h: 120, s: 1, v: 1 });
});

test("打っている途中の 16 進の値は、読めれば選ぶ画面の色になり、読めなければ保存した色のままになる", () => {
  assert.equal(shownHex("804040", "#ffffff"), "#804040");
  assert.equal(shownHex("#804040", undefined), "#804040");
  for (const text of [undefined, "", "80", "8040", "zzz"]) assert.equal(shownHex(text, "#ffffff"), "#ffffff", text);
  assert.equal(shownHex(undefined, undefined), undefined);
});

test("16 進の値を打ってから色合いを選ぶと、打った色の鮮やかさと明るさを使う", () => {
  const typed = recall(hsvOf("#ffffff"), shownHex("804040", "#ffffff")!);
  assert.equal(hexFrom({ ...typed, h: 180 }), "#408080");
});

test("16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない", () => {
  const accepted = {
    "#0a6c96": "#0a6c96",
    "0A6C96": "#0a6c96",
    " #0A6c96 ": "#0a6c96",
    "＃０Ａ６Ｃ９６": "#0a6c96",
    "#fa0": "#ffaa00",
  };
  for (const [text, hex] of Object.entries(accepted)) assert.equal(readHex(text), hex, text);
  for (const text of ["", "#", "#12", "#1234", "#12345", "#1234567", "#0a6c96ff", "#gggggg", "red", "##0a6c96"]) {
    assert.equal(readHex(text), undefined, text);
  }
});
