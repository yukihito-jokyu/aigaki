import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement, Fragment, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

class FakeNode extends EventTarget {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  attributes = new Map<string, unknown>();
  ownerDocument = page;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  style = { setProperty() {} };
  nodeValue = "";
  before: FakeNode | null = null;
  readonly nodeName: string;
  readonly nodeType: number;
  constructor(nodeName: string, nodeType = 1) {
    super();
    this.nodeName = nodeName;
    this.nodeType = nodeType;
  }
  get tagName() {
    return this.nodeName;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes.at(-1) ?? null;
  }
  get textContent(): string {
    return this.nodeValue + this.childNodes.map(({ textContent }) => textContent).join("");
  }
  set textContent(text: string) {
    this.childNodes = [];
    if (text) this.appendChild(page.createTextNode(text));
  }
  get children() {
    return this.childNodes.filter(({ nodeType }) => nodeType === 1);
  }
  showPopover() {}
  scrollIntoView() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  click() {
    propsOf(this).onClick();
  }
  setAttribute(name: string, value: unknown) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  appendChild(child: FakeNode) {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, next: FakeNode | null) {
    child.parentNode?.childNodes.splice(child.parentNode.childNodes.indexOf(child), 1);
    this.childNodes.splice(next ? this.childNodes.indexOf(next) : this.childNodes.length, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    if (child.contains(page.activeElement)) page.activeElement = body;
    return child;
  }
  get around(): FakeNode[] {
    return [this, ...(this.parentNode?.around ?? [])];
  }
  contains(node: FakeNode) {
    return node.around.includes(this);
  }
  all(name: string): FakeNode[] {
    return this.childNodes.flatMap((child) => [...(child.nodeName === name ? [child] : []), ...child.all(name)]);
  }
  get disabled() {
    return this.around.some((node) => /^(button|fieldset)$/.test(node.nodeName) && node.attributes.has("disabled"));
  }
  focus() {
    if (body.contains(this)) page.activeElement = this;
  }
  showModal() {
    this.before = page.activeElement;
    (this.all("button").find(({ disabled }) => !disabled) ?? this).focus();
  }
  // 本物の dialog と同じに、DOM から外した後に閉じても、焦点を戻さない
  close() {
    if (body.contains(this)) this.before?.focus();
  }
}

const page = Object.assign(new EventTarget(), {
  nodeType: 9,
  defaultView: Object.assign(new EventTarget(), { HTMLIFrameElement: class {} }),
  createElement: (name: string) => new FakeNode(name),
  createElementNS: (_: string, name: string) => new FakeNode(name),
  querySelector: (selector: string) => {
    const wanted = [...selector.matchAll(/\[([\w-]+)=(\w+)\]/g)];
    return body.all("button").find(({ attributes }) => wanted.every(([, name, value]) => `${attributes.get(name!)}` === value)) ?? null;
  },
  createTextNode: (text: string) => Object.assign(new FakeNode("#text", 3), { nodeValue: text }),
  activeElement: undefined as unknown as FakeNode,
});
const body = new FakeNode("body");
Object.assign(globalThis, { document: page, window: page.defaultView, innerWidth: 0, innerHeight: 0, addEventListener() {}, removeEventListener() {} });

const vite = await createServer({ root: join(import.meta.dirname, ".."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const load = (path: string) => vite.ssrLoadModule(path);
const { ConfirmDialog, FailureDialog, NameDialog } = await load("/files/Dialogs.tsx");
const { SaveFailed } = await load("/files/SaveDialogs.tsx");
const { RecoverDialog } = await load("/files/RecoverDialog.tsx");
const { MissingFonts } = await load("/editor/panels/MissingFonts.tsx");
const { Choice } = await load("/editor/panels/Field.tsx");

const propsOf = (node: FakeNode) => Object.entries(node).find(([key]) => key.startsWith("__reactProps"))![1] as { onClick: () => void; onCancel: (event: Event) => void };

function open(t: { mock: { timers: { enable: (options: object) => void; tick: (ms: number) => void } } }, draw: (close: () => void) => ReactNode) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  body.childNodes = [];
  const field = body.appendChild(new FakeNode("input"));
  field.focus();
  const at = body.appendChild(new FakeNode("div"));
  const root = createRoot(at as unknown as HTMLElement);
  const show = (dialog: ReactNode) => flushSync(() => root.render(dialog));
  const dialog = () => at.all("dialog")[0];
  show(draw(() => show(null)));
  return {
    dialog,
    show,
    buttons: () => dialog()!.all("button").map(({ disabled }) => !disabled),
    isBack: () => page.activeElement === field,
    wait: (ms: number) => flushSync(() => t.mock.timers.tick(ms)),
    press(key: string) {
      page.dispatchEvent(Object.assign(new Event("keydown"), { key }));
      if (key === "Escape") flushSync(() => propsOf(dialog()!).onCancel(new Event("cancel", { cancelable: true })));
      else if (/^(Enter| )$/.test(key) && page.activeElement.nodeName === "button" && !page.activeElement.disabled) flushSync(() => page.activeElement.click());
    },
  };
}

const failure = { document: { id: "a", name: "注文画面" }, reason: "space", savedAt: 0, copiedAt: 0, copyFailed: false };
const naming = { title: "名前を変える", action: "変える", name: "注文画面", failed: "", save: async () => {}, onClose() {} };
const missing = [{ font: "Gone", places: 1, locked: 0 }];
const unsaved = { id: "a", name: "注文画面", restoredName: "注文画面 復旧", savedAt: 0, copiedAt: 0 };
const saveFailed = (props: object) => createElement(SaveFailed, { failure, lost: ["注文画面"], chosen: false, onRetry() {}, onSaveAs() {}, onQuit() {}, ...props });

const erasing = { arrived: true, title: "原本から文字を消しますか？", text: "", rows: [["設定", "1か所"], ["設定", "2か所"]], action: "文字を消す", run: async () => {} };

const arrived: Record<string, (close: () => void) => ReactNode> = {
  保存失敗: (close) => saveFailed({ onReturn: close }),
  復旧の提案: (close) => createElement(RecoverDialog, { unsaved, recover: async () => {}, onClose: close }),
  使えない書体: (close) => createElement(MissingFonts, { missing, waiting: false, onContinue: close, onReplace: async () => {} }),
  操作の失敗: (close) => createElement(FailureDialog, { title: "変更できませんでした", reason: "もう一度試してください。", onClose: close }, createElement("button", { type: "button", onClick: close }, "ほかのファイルを選ぶ")),
  原本の文字を消す前の確認: (close) => createElement(ConfirmDialog, { ...erasing, onClose: close }),
};

for (const [name, draw] of Object.entries(arrived)) {
  test(`${name}のダイアログは、打っている途中の Enter、空白、Escape で閉じない。打つのをやめて 0.5 秒たったら答えられ、閉じたら、カーソルを元の欄に戻す`, (t) => {
    const { dialog, buttons, isBack, wait, press } = open(t, draw);
    for (const key of ["Enter", " ", "Escape"]) {
      press(key);
      assert.ok(dialog(), `出た直後の ${key} で閉じた`);
    }
    for (const key of ["a", "a", "a", "Enter", " ", "Escape"]) {
      wait(499);
      press(key);
      assert.ok(dialog(), `打ち続けた ${key} で閉じた`);
      assert.ok(!buttons().includes(true), "打っている間は、どのボタンも押せない");
    }
    wait(500);
    assert.ok(!buttons().includes(false), "打つのをやめたら、どのボタンも押せる");
    for (const key of ["Enter", " "]) {
      press(key);
      assert.ok(dialog(), `何も選んでいない ${key} で閉じた`);
    }
    press("Escape");
    assert.equal(dialog(), undefined);
    assert.ok(isBack(), "カーソルが元の欄に戻らない");
  });
}

test("確認や知らせは、答えられない間に押し始めた操作を、答えられるようになってから離しても、答えにしない", (t) => {
  const { dialog, wait } = open(t, () => saveFailed({}));
  const presses = () => (dialog()!.all("fieldset")[0]!.style as { pointerEvents?: string }).pointerEvents || "受ける";
  assert.equal(presses(), "none");
  wait(500);
  assert.equal(presses(), "受ける");
});

test("右の欄の一覧を開いている間に出たら、一覧を閉じ、答えた後は、一覧を開いた欄に戻す", (t) => {
  const panel = (dialog: ReactNode) => createElement(Fragment, null, createElement(Choice, { label: "太さ", value: "a", options: [{ value: "a", name: "Regular" }], onChoose() {} }), dialog);
  const { dialog, show, wait, press } = open(t, () => panel(null));
  const field = body.all("button")[0]!;
  const lists = () => body.all("div").filter(({ attributes }) => attributes.get("role") === "listbox").length;
  flushSync(() => field.click());
  assert.deepEqual([lists(), page.activeElement.attributes.get("role")], [1, "option"]);
  show(panel(saveFailed({ onReturn: () => show(panel(null)) })));
  assert.deepEqual([lists(), page.activeElement === dialog()], [0, true]);
  wait(500);
  press("Escape");
  assert.equal(dialog(), undefined);
  assert.ok(page.activeElement === field, "一覧を開いた欄に戻らない");
});

test("ダイアログの名前は、見出しと同じにする", (t) => {
  const { dialog } = open(t, () => saveFailed({}));
  const [heading] = dialog()!.all("h2");
  assert.equal(heading!.textContent, "「注文画面」を保存できませんでした");
  assert.equal(dialog()!.attributes.get("aria-labelledby"), heading!.attributes.get("id"));
});

test("焦点を受けるダイアログ自体は、線で囲まない。ボタンの線は消さない", () => {
  const styles = readFileSync(join(import.meta.dirname, "../app.css"), "utf8");
  const bare = [...styles.matchAll(/^(.+) \{[^}]*outline: none;/gm)].map(([, selector]) => selector!);
  assert.ok(bare.includes(".modal"));
  assert.deepEqual(bare.filter((selector) => selector.includes("button")), []);
});

test("保存失敗から別名で保存に進み、やめて戻っても、カーソルを元の欄に戻す", (t) => {
  const { show, isBack } = open(t, () => saveFailed({}));
  show(createElement(NameDialog, { ...naming, returnsFocus: true }));
  assert.ok(!isBack());
  show(saveFailed({}));
  show(null);
  assert.ok(isBack());
});

test("人が「保存失敗」を押して開いた画面、名前の入力、削除の確認は、すぐに答えられる", (t) => {
  const confirming = { title: "削除しますか？", text: "", action: "削除", run: async () => {}, onClose() {} };
  for (const dialog of [saveFailed({ chosen: true }), createElement(NameDialog, naming), createElement(ConfirmDialog, confirming)]) {
    const { buttons } = open(t, () => dialog);
    assert.deepEqual([buttons().includes(false), page.activeElement.nodeName], [false, "button"]);
    t.mock.timers.reset();
  }
});

test("原本の文字を消す前の確認は、中身が変わったら出し直し、もう一度待つ。送っている間は、答えも Escape も受けない。同じ名前のページも、1 行ずつ出す", (t) => {
  const closed: string[] = [];
  let finish = () => {};
  const ask = (key: string) => createElement(ConfirmDialog, { ...erasing, cancel: "閉じる", key, run: () => new Promise<void>((done) => (finish = done)), onClose: () => closed.push(key) });
  const { dialog, show, buttons, wait, press } = open(t, () => ask("前"));
  assert.deepEqual(["dt", "button"].map((tag) => dialog()!.all(tag).map(({ textContent }) => textContent)), [["設定", "設定"], ["閉じる", "文字を消す"]]);
  wait(500);
  assert.deepEqual(buttons(), [true, true]);
  show(ask("後"));
  assert.deepEqual([buttons(), page.activeElement === dialog()], [[false, false], true]);
  press("Enter");
  press("Escape");
  wait(500);
  flushSync(() => dialog()!.all("button")[1]!.click());
  press("Escape");
  assert.deepEqual([buttons(), closed], [[false, false], []]);
  finish();
});

test("書体の選び直しに進んでも、打っている途中のキーで戻らない。戻って閉じたら、カーソルを元の欄に戻す", (t) => {
  const { dialog, buttons, isBack, wait, press } = open(t, (close) => createElement(MissingFonts, { missing, waiting: false, onContinue: close, onReplace: async () => {} }));
  const title = () => dialog()!.all("h2")[0]!.textContent;
  wait(500);
  flushSync(() => dialog()!.all("button").at(-1)!.click());
  assert.equal(title(), "書体を選び直す");
  const back = () => buttons().at(-2);
  for (const key of ["Escape", "a", "Escape"]) {
    press(key);
    wait(499);
    assert.deepEqual([title(), back()], ["書体を選び直す", false], key);
  }
  wait(1);
  assert.equal(back(), true);
  press("Escape");
  assert.notEqual(title(), "書体を選び直す");
  wait(500);
  press("Escape");
  assert.deepEqual([dialog(), isBack()], [undefined, true]);
});

test("復旧している間は、ボタンと Escape を受けない", (t) => {
  const { dialog, buttons, wait, press } = open(t, (close) => createElement(RecoverDialog, { unsaved, recover: () => new Promise(() => {}), onClose: close }));
  wait(500);
  flushSync(() => dialog()!.all("button")[1]!.click());
  press("Escape");
  assert.ok(dialog(), "復旧の途中で閉じた");
  assert.deepEqual(buttons(), [false, false]);
});

test("保存失敗の画面に、人がその失敗を押して開いたかを、失敗の番号で渡す。そこから進む別名で保存も、閉じたらカーソルを元の欄に戻す", () => {
  const app = readFileSync(join(import.meta.dirname, "../App.tsx"), "utf8");
  for (const wiring of ["onFailure={() => setChosen(editing?.alert)}", "chosen={chosen === failure.alert}", 'returnsFocus\n          title="別名で保存"']) assert.ok(app.includes(wiring), wiring);
});

test("名前を入れるダイアログは、空白だけの名前では決められない", () => {
  const settled = (name: string) => !/<button type="submit"[^>]* disabled/.test(renderToStaticMarkup(createElement(NameDialog, { ...naming, name })));
  assert.deepEqual(["ボタン", "", " \u3000"].map(settled), [true, false, false]);
});
