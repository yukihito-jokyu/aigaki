import assert from "node:assert/strict";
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
  setSelectionRange() {}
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
    typing = useTyping(host, undefined, document, pageId, undefined, edits, [], (writing) => written.push(writing));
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
