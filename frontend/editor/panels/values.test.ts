import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { common, hexOf, hintOf, MIXED, readColumns, readLength, readName, readOpacity, readPosition, readSeconds, readSides, readSize, spokenOf, withHex } from "./values.ts";

const unread = (text: string) =>
  `「${text}」を、書いたとおりの数として読まない。直し方: frontend/editor/panels/values.ts の readPosition か、それを使う readLength、readOpacity、readSides、readColumns、readSeconds を直す。日本語入力で入る数字と記号は、半角の数字と「-」に直してから読む`;

test("大きさは、0 以上の数だけを受け付け、全角の数字も読む", () => {
  const accepted = { "390": 390, "0": 0, " 12.5 ": 12.5, "８４４": 844, "１２．５": 12.5 };
  for (const [text, length] of Object.entries(accepted)) assert.equal(readLength(text), length, unread(text));
  for (const text of ["", " ", "-1", "−1", "abc", "390px", "1e3", "0x10", "NaN", "Infinity", "1.2.3", "9".repeat(400)]) {
    assert.equal(readLength(text), undefined, text);
  }
});

test("文字の大きさと行間は、0 より大きい数だけを受け付ける", () => {
  assert.deepEqual(["1", "0.5", "２８"].map(readSize), [1, 0.5, 28]);
  for (const text of ["0", "0.0", "-1", "", "abc"]) assert.equal(readSize(text), undefined, text);
});

test("位置は、負の数も受け付け、全角の数字とマイナス記号も読む", () => {
  const accepted = { "390": 390, "-1": -1, " -12.5 ": -12.5, "0.0625": 0.0625, "－８４４": -844, "−5": -5, "−１２．５": -12.5, "0": 0 };
  for (const [text, position] of Object.entries(accepted)) assert.equal(readPosition(text), position, unread(text));
  for (const text of ["", "-", "--1", "−", "-−1", "ー5", "ー５", "‐5", "+1", "- 1", "abc", "1e3", "-0x10", "-Infinity", "9".repeat(400)]) {
    assert.equal(readPosition(text), undefined, text);
  }
});

test("不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける", () => {
  for (const [text, opacity] of Object.entries({ "50": 50, "50%": 50, "５０％": 50, " 12.5 % ": 12.5, "0": 0, "100%": 100 })) assert.equal(readOpacity(text), opacity, unread(text));
  for (const text of ["", "%", "-1", "100.1", "101%", "50%%", "abc"]) assert.equal(readOpacity(text), undefined, text);
  for (const [text, sides] of Object.entries({ "3": 3, "６": 6, "60": 60 })) assert.equal(readSides(text), sides, unread(text));
  for (const text of ["", "2", "61", "5.5", "-5", "abc"]) assert.equal(readSides(text), undefined, text);
});

test("列数は、1 以上の整数だけを受け付け、全角の数字も読む", () => {
  for (const [text, columns] of Object.entries({ "1": 1, "３": 3, "１２": 12, " 2 ": 2, "　２": 2, "２．０": 2, "61": 61, "9007199254740991": 9007199254740991 })) assert.equal(readColumns(text), columns, unread(text));
  for (const text of ["", " ", "0", "０", "-1", "−1", "－1", "ー1", "‐2", "+2", "＋２", "1.5", "１．５", "２。", "１、０００", "１，０００", "2列", "abc", "9007199254740992", "9".repeat(400)]) assert.equal(readColumns(text), undefined, text);
});

test("時間は、0 から 10 までの秒を受け付け、全角の数字と「．」、後ろの「秒」と「s」も読む。「。」「，」「ー」は、小数点とも数とも読まない", () => {
  for (const [text, seconds] of Object.entries({ "0": 0, "0.2": 0.2, "10": 10, "１．５": 1.5, " 3 ": 3, "　３　": 3, "2秒": 2, "0.3 秒": 0.3, "０．３　秒": 0.3, "1s": 1, "１ｓ": 1 })) assert.equal(readSeconds(text), seconds, unread(text));
  for (const text of ["", "秒", "s", "-1", "−1", "－1", "ー1", "10.1", "11", "0。2", "0，2", "0,2", "0、2", "2秒秒", "200ms", "1分", "abc", "9".repeat(400)]) assert.equal(readSeconds(text), undefined, text);
});

test("選んだ要素の値がすべて同じならその値、1 つでも違えば混在になる", () => {
  assert.equal(common([16]), 16);
  assert.equal(common([16, 16, 16]), 16);
  assert.equal(common([16, 16, 24]), MIXED);
  assert.equal(common([undefined, undefined]), undefined, "どれにも塗りがない");
  assert.equal(common([undefined, "#ffffff"]), MIXED, "片方だけに塗りがある");
  assert.equal(common(["#ffffff", undefined]), MIXED, "片方だけに塗りがある");
  assert.notEqual(common(["-", "-"]), MIXED, "「-」という名前とは区別する");
});

test("混在の欄には「-」を出し、値がそろっていないことを読み上げる", () => {
  assert.deepEqual([hintOf(MIXED), spokenOf("余白", MIXED)], ["-", "余白、値がそろっていません"]);
  assert.deepEqual([hintOf("-"), spokenOf("書体", "-")], [undefined, "書体"], "「-」という名前の書体");
  assert.deepEqual([hintOf(0), spokenOf("余白", 0)], [undefined, "余白"]);
});

test("空白だけの名前は受け付けない", () => {
  for (const text of ["", " ", "　"]) assert.equal(readName(text), undefined, JSON.stringify(text));
  assert.equal(readName("詳細 画面"), "詳細 画面");
});

test("欄に入っていて、まだ何も打っていない間に値が替わったら、新しい値の全体を選ぶ。打ち始めた値は、そのまま残す", () => {
  const field = readFileSync(join(import.meta.dirname, "Field.tsx"), "utf8");
  const lines = field.slice(field.indexOf("function DraftInput"), field.indexOf("type SizeFieldProps")).split("\n").map((line) => line.trim());
  const from = lines.indexOf("useLayoutEffect(() => {");
  assert.deepEqual(
    [lines.slice(from, from + 3), lines.filter((line) => /^(const shown|const input|ref|value)\b/.test(line))],
    [
      ["useLayoutEffect(() => {", "if (text === undefined && (refused.current || document.activeElement === input.current)) input.current!.select();", "}, [shown]);"],
      ['const shown = text ?? (value === MIXED || value === undefined ? "" : `${value}${unit}`);', "const input = useRef<HTMLInputElement>(null);", "ref={input}", "value={shown}"],
    ],
    "値が替わると、ブラウザーは選択を外す。X を入れて Tab で Y へ移り、300 と打つと、前の 110 の後ろに足されて 110300 になる",
  );
});

test("色は、選んだ値のとおりに変わり、透明度は変わらない", () => {
  assert.deepEqual(withHex("#0a6c96"), { r: 10, g: 108, b: 150, a: 255 });
  assert.deepEqual(withHex("#ff0001", { r: 1, g: 2, b: 3, a: 4 }), { r: 255, g: 0, b: 1, a: 4 });
  assert.equal(hexOf({ r: 10, g: 108, b: 150, a: 4 }), "#0a6c96");
});
