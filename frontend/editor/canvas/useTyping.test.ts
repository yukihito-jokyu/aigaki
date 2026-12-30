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
  selectionDirection = "forward";
  style = {};
  removed = false;
  setAttribute() {}
  selected?: [number, number, string];
  setSelectionRange(start: number, end: number, direction: string) {
    this.selected = [start, end, direction];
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
  assert.deepEqual([written.map(({ page, text }) => [page, text]), field.removed], [[["前のページ", "へんかん"]], true], "前のページの文字が、次のページの上に開いたまま残る。直し方: useTyping.ts で、pageId が替わったら confirm を呼ぶ");
});

test("⌘S と終了では、変換の途中でも、いまの文字を送り、欄を開いたまま続きを打てる。最後に送った文字から変わったときだけ、もう一度送る", async () => {
  const ways: Record<string, (edits: ReturnType<typeof editing>) => Promise<void>> = { "⌘S": (edits) => edits.save(async () => {}), 終了: (edits) => edits.settle() };
  for (const [way, confirmed] of Object.entries(ways)) {
    const host = { current: new FakeElement() as unknown as HTMLElement };
    const document = { pages: [{ id: "p" }], elements: {} } as unknown as Contents;
    const states: string[] = [];
    const edits = editing(async (state) => void states.push(state));
    const written: string[] = [];
    let typing!: ReturnType<typeof useTyping>;
    function Screen({ covered }: { covered: boolean }) {
      typing = useTyping(host, undefined, document, "p", undefined, edits, [], ({ text }) => written.push(text), covered);
      return null;
    }
    const root = createRoot(new FakeElement() as unknown as HTMLElement);
    const show = (covered: boolean) => flushSync(() => root.render(createElement(Screen, { covered })));
    show(false);
    const start = (text: string) => {
      flushSync(() => typing.start({ id: "a", page: "p", text } as Writing));
      return made.at(-2)!;
    };
    const type = (field: FakeElement, value: string) => {
      field.value = value;
      flushSync(() => field.dispatchEvent(new Event("input")));
    };
    const settle = async () => {
      await confirmed(edits);
      await new Promise(setImmediate);
    };

    const field = start("前");
    await settle();
    assert.deepEqual([written, field.removed, states.at(-1)], [[], false, "none"], `${way}: 何も打っていない`);
    field.dispatchEvent(new Event("compositionstart"));
    type(field, "へんかん");
    await settle();
    assert.deepEqual([written, field.removed], [["へんかん"], false], `${way}: 変換の途中`);
    assert.equal(states.at(-1), "none", `${way}: 打ち足していないのに、確定前の値があると伝えると、終了が 2 秒待つ`);
    type(field, "変換");
    await new Promise(setImmediate);
    assert.equal(states.at(-1), "held", `${way}: 続けて打った`);
    await settle();
    assert.deepEqual([written, field.removed], [["へんかん", "変換"], false], `${way}: 2 回目`);
    type(field, "前");
    flushSync(() => field.dispatchEvent(new Event("blur")));
    assert.deepEqual([written, field.removed], [["へんかん", "変換", "前"], true], `${way}: 初めの文字に打ち直した`);

    const again = start("前");
    type(again, "後");
    await settle();
    flushSync(() => typing.finish());
    assert.deepEqual([written.splice(0), again.removed], [["へんかん", "変換", "前", "後"], true], `${way}: 打ち足さずに終えた`);

    const added = start("");
    type(added, "新");
    await settle();
    type(added, "");
    show(true);
    const fields = made.length;
    flushSync(() => added.dispatchEvent(new Event("blur")));
    show(false);
    assert.deepEqual([written, made.length], [["新", ""], fields], `${way}: 保存した新しい文字を全部消したら、知らせを閉じた後に、書き始めない`);
  }
});

test("打っている途中にダイアログが出たら、確定し、閉じた後に、同じ範囲を選んだ所から打てる。人が先に編集を終えていたら、書き始めない", () => {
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
  Object.assign(field(), { value: "こんxにちは", selectionStart: 1, selectionEnd: 3, selectionDirection: "backward" });

  show("こんにちは", true);
  const first = field();
  flushSync(() => first.dispatchEvent(new Event("blur")));
  assert.deepEqual([written, first.removed], [["こんxにちは"], true]);
  show("こんxにちは", false);
  assert.notEqual(field(), first);
  assert.deepEqual([field().value, field().removed, field().selected], ["こんxにちは", false, [1, 3, "backward"]]);

  const second = field();
  flushSync(() => second.dispatchEvent(new Event("blur")));
  show("こんxにちは", true);
  show("こんxにちは", false);
  assert.deepEqual([field() === second, second.removed], [true, true]);
});

test("前からある文字を全部消したら、文書にまだ残っていても、ダイアログを閉じた後に書き始めない", async () => {
  const host = { current: new FakeElement() as unknown as HTMLElement };
  const element = { name: "題", x: 0, y: 0, width: 90, height: 24, text: { text: "ボタン", fontSize: { direct: 16 }, lineHeight: { direct: 24 }, color: { direct: { r: 0, g: 0, b: 0, a: 255 } } } };
  const document = { pages: [{ id: "p", children: ["a"] }], elements: { a: element } } as unknown as Contents;
  const edits = editing(async () => {});
  const written: string[] = [];
  let typing!: ReturnType<typeof useTyping>;
  function Screen({ covered }: { covered: boolean }) {
    typing = useTyping(host, undefined, document, "p", undefined, edits, [], ({ text }) => written.push(text), covered);
    return null;
  }
  const root = createRoot(new FakeElement() as unknown as HTMLElement);
  const show = (covered: boolean) => flushSync(() => root.render(createElement(Screen, { covered })));
  show(false);
  flushSync(() => typing.start({ id: "a", page: "p", text: "ボタン" } as Writing));
  const field = made.at(-2)!;
  field.value = "";
  flushSync(() => field.dispatchEvent(new Event("input")));
  await edits.save(async () => {});
  show(true);
  const fields = made.length;
  flushSync(() => field.dispatchEvent(new Event("blur")));
  show(false);
  assert.deepEqual([written, field.removed, made.length], [[""], true, fields], "原本の文字を ⌘S で空にして「文字を消す」を押すと、消した文字がキャンバスに残り、続けて打つと文書にも戻る。直し方: useTyping.ts で、全部消していたら書き始めない");
});

test("まだ何も打っていない新しい文字は、ダイアログを閉じた後に書き始める。打った後になくなった文字と、ページが替わった後は、書き始めない", () => {
  const cases: [name: string, text: string, typed: string, pageAfter: string, starts: boolean][] = [
    ["何も打っていない", "", "", "p", true],
    ["打った後になくなった", "", "abc", "p", false],
    ["前からある文字を全部消した", "こんにちは", "", "p", false],
    ["ページが替わった", "", "", "q", false],
  ];
  for (const pressed of ["打っている途中", "押している途中"])
    for (const [name, text, typed, pageAfter, starts] of cases) {
      if (pressed === "押している途中" && text !== typed) continue;
      const host = { current: new FakeElement() as unknown as HTMLElement };
      const document = { pages: [{ id: "p" }, { id: "q" }], elements: {} } as unknown as Contents;
      const edits = editing(async () => {});
      let typing!: ReturnType<typeof useTyping>;
      function Screen({ pageId, covered }: { pageId: string; covered: boolean }) {
        typing = useTyping(host, undefined, document, pageId, undefined, edits, [], () => {}, covered);
        return null;
      }
      const root = createRoot(new FakeElement() as unknown as HTMLElement);
      const show = (pageId: string, covered: boolean) => flushSync(() => root.render(createElement(Screen, { pageId, covered })));
      const start = () => flushSync(() => typing.start({ id: "new", page: "p", text } as Writing));
      show("p", false);
      const before = made.length;
      if (pressed === "打っている途中") start();
      show("p", true);
      if (pressed === "押している途中") {
        start();
        assert.equal(made.length, before, "ダイアログの下で、文字を書く欄を出した");
      } else {
        const field = made.at(-2)!;
        field.value = typed;
        flushSync(() => field.dispatchEvent(new Event("blur")));
      }
      const fields = made.length;
      show(pageAfter, true);
      show(pageAfter, false);
      assert.equal(made.length > fields, starts, `${pressed}、${name}`);
    }
});

test("キャンバスは、ダイアログが出ているかを、文字の入力に渡す", () => {
  assert.ok(readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8").includes("useTyping(host, engine, settled, pageId, view, edits, arriving, onWrite, covered)"));
});
