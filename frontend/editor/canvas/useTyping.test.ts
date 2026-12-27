import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Contents } from "../../render/document.ts";
import { editing } from "../../sync/editing.ts";
import type { Writing } from "../tools/texts.ts";
import { useTyping } from "./useTyping.ts";

class FakeElement extends EventTarget {
  nodeType = 1;
  tagName = "DIV";
  ownerDocument = page;
  value = "";
  selectionStart = 0;
  selectionEnd = 0;
  style = {};
  removed = false;
  setAttribute() {}
  selected?: [number, number];
  setSelectionRange(start: number, end: number) {
    this.selected = [start, end];
  }
  append() {}
  focus() {}
  blur() {}
  remove() {
    this.removed = true;
  }
}

const made: FakeElement[] = [];
const page = Object.assign(new EventTarget(), {
  nodeType: 9,
  activeElement: null,
  defaultView: Object.assign(new EventTarget(), { HTMLIFrameElement: class {} }),
  createElement: () => {
    const element = new FakeElement();
    made.push(element);
    return element;
  },
});
Object.assign(globalThis, { document: page, window: page.defaultView });

test("ページが替わったら、変換の途中の文字も確定し、書き始めたページに入れて閉じる", () => {
  const host = { current: new FakeElement() as unknown as HTMLElement };
  const document = { pages: [], elements: {} } as unknown as Contents;
  const written: Writing[] = [];
  const edits = editing(async () => {});
  let typing!: ReturnType<typeof useTyping>;
  function Screen({ pageId }: { pageId: string }) {
    typing = useTyping(host, undefined, document, pageId, undefined, edits, [], (writing) => written.push(writing), false);
    return null;
  }
  const root = createRoot(new FakeElement() as unknown as HTMLElement);
  const show = (pageId: string) => flushSync(() => root.render(createElement(Screen, { pageId })));
  show("前のページ");
  flushSync(() => typing.start({ id: "a", page: "前のページ", text: "" } as Writing));
  const field = made.at(-2)!;
  field.dispatchEvent(new Event("compositionstart"));
  field.value = "へんかん";
  field.dispatchEvent(new Event("input"));

  show("前のページ");
  assert.deepEqual([written, field.removed], [[], false]);
  show("次のページ");
  assert.deepEqual([written.map(({ page, text }) => [page, text]), field.removed], [[["前のページ", "へんかん"]], true]);
});

test("打っている途中にダイアログが出たら、確定し、閉じた後に、続きから打てる。人が先に編集を終えていたら、書き始めない", () => {
  const host = { current: new FakeElement() as unknown as HTMLElement };
  const documentWith = (text: string) =>
    ({
      pages: [{ id: "p", children: ["a"] }],
      elements: { a: { name: "見出し", x: 0, y: 0, width: 90, height: 24, text: { text, fontSize: { direct: 16 }, lineHeight: { direct: 24 }, color: { direct: { r: 0, g: 0, b: 0, a: 255 } } } } },
    }) as unknown as Contents;
  const edits = editing(async () => {});
  const written: string[] = [];
  let typing!: ReturnType<typeof useTyping>;
  function Screen({ text, covered }: { text: string; covered: boolean }) {
    typing = useTyping(host, undefined, documentWith(text), "p", undefined, edits, [], (writing) => written.push(writing.text), covered);
    return null;
  }
  const root = createRoot(new FakeElement() as unknown as HTMLElement);
  const show = (text: string, covered: boolean) => flushSync(() => root.render(createElement(Screen, { text, covered })));
  const field = () => made.at(-2)!;
  show("こんにちは", false);
  flushSync(() => typing.start({ id: "a", page: "p", text: "こんにちは" } as Writing));
  Object.assign(field(), { value: "こんxにちは", selectionStart: 3, selectionEnd: 3 });

  show("こんにちは", true);
  const first = field();
  flushSync(() => first.dispatchEvent(new Event("blur")));
  assert.deepEqual([written, first.removed], [["こんxにちは"], true]);
  show("こんxにちは", false);
  assert.notEqual(field(), first);
  assert.deepEqual([field().value, field().removed, field().selected], ["こんxにちは", false, [3, 3]]);

  const second = field();
  flushSync(() => second.dispatchEvent(new Event("blur")));
  show("こんxにちは", true);
  show("こんxにちは", false);
  assert.deepEqual([field() === second, second.removed], [true, true]);
});

test("キャンバスは、ダイアログが出ているかを、文字の入力に渡す", () => {
  assert.ok(readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8").includes("useTyping(host, engine, settled, pageId, view, edits, arriving, onWrite, covered)"));
});
