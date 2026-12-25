import assert from "node:assert/strict";
import { test } from "node:test";
import { openField, type Typed } from "./typing.ts";

class FakeElement extends EventTarget {
  value = "";
  selectionStart = 0;
  selectionEnd = 0;
  selectionDirection = "none";
  style: { [name: string]: string } = {};
  scrollLeft = 0;
  scrollTop = 0;
  removed = false;
  setAttribute() {}
  setSelectionRange(start: number, end: number, direction: string) {
    Object.assign(this, { selectionStart: start, selectionEnd: end, selectionDirection: direction });
  }
  focus() {
    page.activeElement = this;
  }
  blur() {
    page.activeElement = null;
    this.dispatchEvent(new Event("blur"));
  }
  remove() {
    this.removed = true;
  }
}

const made: FakeElement[] = [];
const page = Object.assign(new EventTarget(), {
  activeElement: null as FakeElement | null,
  createElement: () => {
    const element = new FakeElement();
    made.push(element);
    return element;
  },
  createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left: 300, top: 200 }] }),
});
Object.defineProperty(globalThis, "document", { value: page });

function open(text = "") {
  const seen = { typed: [] as Typed[], keys: [] as string[], left: 0 };
  const field = openField({ append() {} } as unknown as HTMLElement, text, {
    onType: (typed) => seen.typed.push(typed),
    onKey: ({ key }) => seen.keys.push(key),
    onLeave: () => seen.left++,
  });
  field.focus();
  const input = made.at(-2)!;
  const put = (text: string, at = text.length) => {
    input.value = text;
    input.setSelectionRange(at, at, "none");
    input.dispatchEvent(new Event("input"));
  };
  const compose = (type: string, data = "") => input.dispatchEvent(Object.assign(new Event(type), { data }));
  return { field, input, seen, put, compose };
}

test("変換中の文字の範囲を、確定した文字と分けて伝える", () => {
  const { input, seen, put, compose } = open("これは");
  input.setSelectionRange(2, 2, "none");
  compose("compositionstart");
  for (const marked of ["に", "にほん", "日本"]) {
    compose("compositionupdate", marked);
    put(`これ${marked}は`, 2 + marked.length);
    assert.deepEqual(seen.typed.at(-1), { text: `これ${marked}は`, anchor: 2 + marked.length, focus: 2 + marked.length, marked: { from: 2, to: 2 + marked.length } });
  }
  compose("compositionend", "日本");
  assert.deepEqual(seen.typed.at(-1), { text: "これ日本は", anchor: 4, focus: 4, marked: undefined });
});

test("後ろ向きに選んだ範囲では、始めの側にカーソルがある", () => {
  const { field, seen } = open("あいう");
  field.select(3, 1);
  assert.deepEqual([seen.typed.at(-1)!.anchor, seen.typed.at(-1)!.focus], [3, 1]);
  field.select(1, 3);
  assert.deepEqual([seen.typed.at(-1)!.anchor, seen.typed.at(-1)!.focus], [1, 3]);
});

test("閉じると、変換中の文字も含めて返し、その後に届く入力は次の編集に混ざらない", () => {
  const first = open();
  first.compose("compositionstart");
  first.compose("compositionupdate", "にほん");
  first.put("にほん");
  assert.equal(first.field.close(), "にほん");
  assert.equal(page.activeElement, null, "変換を続けられないように、焦点を外す");
  assert.equal(first.input.removed, true);
  const before = first.seen.typed.length;

  const second = open();
  first.compose("compositionupdate", "にほんご");
  first.put("にほんご");
  first.input.dispatchEvent(Object.assign(new Event("keydown"), { key: "a" }));
  assert.deepEqual([first.seen.typed.length, first.seen.keys, second.input.value, second.field.close()], [before, [], "", ""]);
  assert.equal(first.seen.left, 0, "閉じるときの blur で、もう一度終わらせない");
});

test("ウィンドウが裏に回っても編集を続け、ほかの欄に移ったら終える", () => {
  const { input, seen } = open();
  input.dispatchEvent(new Event("blur"));
  assert.equal(seen.left, 0, "焦点は入力欄のまま");
  input.blur();
  assert.equal(seen.left, 1);
});

test("入力欄の中が長い文字でスクロールしていても、変換の候補の位置を、描いた文字に合わせる", () => {
  const { field, input } = open("長い文字");
  const look = { x: 100, y: 100, width: 50, height: 24, fontSize: 16, lineHeight: 24, align: "", wraps: true };
  field.follow(look, { x: 310, y: 205 });
  assert.equal(input.style.transform, "translate(10px, 5px)");
  Object.assign(input, { scrollLeft: 26, scrollTop: 21 });
  field.follow(look, { x: 310, y: 205 });
  assert.equal(input.style.transform, "translate(36px, 26px)");
});
