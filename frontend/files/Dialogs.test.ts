import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement, Fragment, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { editing, onRefused } from "../sync/editing.ts";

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
  querySelector() {
    return this.all("div").find(({ attributes }) => attributes.get("role") === "slider");
  }
  selected = false;
  select() {
    this.selected = true;
  }
  focus() {
    const left = page.activeElement;
    if (!body.contains(this) || left === this) return;
    page.activeElement = this;
    if (left) propsOf(left)?.onBlur?.();
  }
  showModal() {
    this.before = page.activeElement;
    this.setAttribute("open", "");
    raised.push(this);
    (this.all("button").find(({ disabled }) => !disabled) ?? this).focus();
  }
  // 本物の dialog と同じに、DOM から外した後に閉じても、焦点を戻さない
  close() {
    this.removeAttribute("open");
    if (body.contains(this)) this.before?.focus();
  }
}

const raised: FakeNode[] = [];
const topDialog = () => raised.findLast((dialog) => body.contains(dialog) && dialog.attributes.has("open"));
let refusedBefore = false;

// Chrome と新しい WebKit は、断られた次の Escape では、cancel を止めさせずに、いちばん上のダイアログを閉じる
function closeByBrowser() {
  const dialog = topDialog();
  if (!dialog) return;
  const cancel = new Event("cancel", { cancelable: !refusedBefore });
  flushSync(() => propsOf(dialog).onCancel?.(cancel));
  refusedBefore = cancel.defaultPrevented;
  if (!refusedBefore) dialog.close();
}

// 本物と同じに、window が capture で受けるものは、document より先に呼ぶ
const capturing = new EventTarget();
class FakeWindow extends EventTarget {
  HTMLIFrameElement = class {};
  addEventListener(type: string, listener: EventListener, capture?: boolean) {
    if (capture) capturing.addEventListener(type, listener);
    else super.addEventListener(type, listener);
  }
}

const page = Object.assign(new EventTarget(), {
  nodeType: 9,
  defaultView: new FakeWindow(),
  createElement: (name: string) => new FakeNode(name),
  createElementNS: (_: string, name: string) => new FakeNode(name),
  querySelector: (selector: string) => {
    if (selector === "dialog[open]") return body.all("dialog").find(({ attributes }) => attributes.has("open")) ?? null;
    const wanted = [...selector.matchAll(/\[([\w-]+)=(\w+)\]/g)];
    return body.all("button").find(({ attributes }) => wanted.every(([, name, value]) => `${attributes.get(name!)}` === value)) ?? null;
  },
  elementFromPoint: () => topDialog() ?? body,
  createTextNode: (text: string) => Object.assign(new FakeNode("#text", 3), { nodeValue: text }),
  activeElement: undefined as unknown as FakeNode,
});
const body = new FakeNode("body");
Object.assign(globalThis, { document: page, window: page.defaultView, innerWidth: 0, innerHeight: 0, addEventListener() {}, removeEventListener() {}, getSelection: () => ({ removeAllRanges: () => body.all("input").forEach((input) => (input.selected = false)) }) });

const vite = await createServer({ root: join(import.meta.dirname, ".."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const load = (path: string) => vite.ssrLoadModule(path);
const { ConfirmDialog, FailureDialog, NameDialog } = await load("/files/Dialogs.tsx");
const { SaveFailed } = await load("/files/SaveDialogs.tsx");
const { RecoverDialog } = await load("/files/RecoverDialog.tsx");
const { MissingFonts, ReplaceFonts } = await load("/editor/panels/MissingFonts.tsx");
const { Choice, ColorField, Field, LongField, SizeField } = await load("/editor/panels/Field.tsx");
const { erasing } = await load("/editor/panels/components.ts");
const { DesignPanel } = await load("/editor/panels/DesignPanel.tsx");
const { AxisFields } = await load("/editor/panels/InstanceFields.tsx");

type Props = { onClick: (event?: object) => void; onCancel?: (event: Event) => void; onSubmit: (event: object) => void; onChange: (event: object) => void; onKeyDown: (event: object) => void; onBlur?: () => void; onMouseDown?: (event: object) => void; onDragStart?: (event: object) => void };
const propsOf = (node: FakeNode) => Object.entries(node).find(([key]) => key.startsWith("__reactProps"))?.[1] as Props;

const CONVERTING = 229;

let shown: Root | undefined;

function open(t: { mock: { timers: { enable: (options: object) => void; tick: (ms: number) => void } } }, draw: (close: () => void) => ReactNode) {
  shown?.unmount();
  refusedBefore = false;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  body.childNodes = [];
  const field = body.appendChild(new FakeNode("input"));
  field.focus();
  const at = body.appendChild(new FakeNode("div"));
  const root = (shown = createRoot(at as unknown as HTMLElement));
  const show = (dialog: ReactNode) => flushSync(() => root.render(dialog));
  const dialog = () => at.all("dialog")[0];
  show(draw(() => show(null)));
  return {
    dialog,
    show,
    buttons: () => dialog()!.all("button").map(({ disabled }) => !disabled),
    isOpen: () => !!dialog()?.attributes.has("open"),
    isBack: () => page.activeElement === field,
    wait: (ms: number) => flushSync(() => t.mock.timers.tick(ms)),
    press(key: string, keyCode = 0) {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { key, keyCode });
      flushSync(() => [capturing, page, page.defaultView].forEach((target) => target.dispatchEvent(event)));
      if (key !== "Escape") refusedBefore = false;
      if (event.defaultPrevented || keyCode === CONVERTING) return;
      if (key === "Escape") closeByBrowser();
      else if (/^(Enter| )$/.test(key) && page.activeElement.nodeName === "button" && !page.activeElement.disabled) flushSync(() => page.activeElement.click());
    },
  };
}

const failure = { document: { id: "a", name: "注文画面" }, reason: "space", savedAt: 0, copiedAt: 0, copyFailed: false };
const naming = { title: "名前を変える", action: "変える", name: "注文画面", failed: "", save: async () => {}, onClose() {} };
const missing = [{ font: "Gone", places: 1, locked: 0 }];
const unsaved = { id: "a", name: "注文画面", restoredName: "注文画面 復旧", savedAt: 0, copiedAt: 0 };
const saveFailed = (props: object) => createElement(SaveFailed, { failure, lost: ["注文画面"], chosen: false, onRetry() {}, onSaveAs() {}, onQuit() {}, ...props });

const arrived: Record<string, (close: () => void) => ReactNode> = {
  保存失敗: (close) => saveFailed({ onReturn: close }),
  復旧の提案: (close) => createElement(RecoverDialog, { unsaved, recover: async () => {}, onClose: close }),
  使えない書体: (close) => createElement(MissingFonts, { missing, waiting: false, onContinue: close, onReplace: async () => {} }),
  操作の失敗: (close) => createElement(FailureDialog, { title: "変更できませんでした", reason: "もう一度試してください。", onClose: close }, createElement("button", { type: "button", onClick: close }, "ほかのファイルを選ぶ")),
  原本の文字を消す前の確認: (close) => createElement(FailureDialog, { ...erasing({ texts: [], links: [] }, close), onClose: close }),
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
    assert.ok(!dialog(), "Escape で閉じない");
    assert.ok(isBack(), "カーソルが元の欄に戻らない");
  });
}

test("使用中の原本の知らせと、原本の文字を消す前の確認は、ページごとの数を、同じ名前のページも 1 行ずつ出す。「閉じる」か「やめる」の右の、主のボタンから次へ進む", (t) => {
  const ran: string[] = [];
  const rows = [["設定", "1か所"], ["設定", "2か所"]];
  const texts = (dialog: () => FakeNode | undefined) => ["dt", "dd", "button"].map((tag) => dialog()!.all(tag).map(({ textContent }) => textContent));
  const inUse = open(t, () => createElement(FailureDialog, { title: "", reason: "", rows, next: { name: "使っている場所を見る", run: () => ran.push("見る") }, onClose: () => ran.push("閉じる") }));
  assert.deepEqual(texts(inUse.dialog), [["設定", "設定"], ["1か所", "2か所"], ["閉じる", "使っている場所を見る"]]);
  assert.deepEqual(inUse.dialog()!.all("button").map(({ attributes }) => attributes.get("class")), ["button quiet", "button"]);
  inUse.wait(500);
  for (const button of inUse.dialog()!.all("button")) flushSync(() => button.click());
  assert.deepEqual(ran, ["閉じる", "見る"]);
  t.mock.timers.reset();
  const { dialog } = open(t, () => createElement(FailureDialog, { ...erasing({ texts: rows, links: [] }, () => {}), onClose() {} }));
  assert.deepEqual(texts(dialog), [["設定", "設定"], ["1か所", "2か所"], ["やめる", "文字を消す"]]);
});

test("断られた知らせを Escape で閉じた後に出る、変数を消すかを聞く窓は、「やめる」にカーソルを置き、同じ Escape では閉じない", (t) => {
  let refused = true;
  const drawn = () =>
    createElement(
      Fragment,
      null,
      refused ? null : createElement(ConfirmDialog, confirming),
      refused ? createElement(FailureDialog, { title: "変更できませんでした", reason: "", onClose: () => ((refused = false), show(drawn())) }) : null,
    );
  const { dialog, show, buttons, isOpen, wait, press } = open(t, drawn);
  wait(500);
  press("Escape");
  assert.deepEqual([dialog()?.all("h2")[0]!.textContent, isOpen(), buttons()], [confirming.title, true, [true, true]]);
  assert.equal(page.activeElement, dialog()!.all("button")[0]);
});

test("変数を削除する前の窓は、残す値と数を 1 行ずつ出し、「やめる」にカーソルを置く。消している間は、どのボタンも押せない", (t) => {
  const { dialog, buttons } = open(t, () => createElement(ConfirmDialog, { ...confirming, rows: [["ライトの値にする2か所", "#33415c"], ["「一覧」で見た目が変わる部品", "1か所"]], other: { name: "使っている場所を見る", run() {} } }));
  const texts = (tag: string) => dialog()!.all(tag).map(({ textContent }) => textContent);
  assert.deepEqual([texts("dt"), texts("dd"), texts("button")], [["ライトの値にする2か所", "「一覧」で見た目が変わる部品"], ["#33415c", "1か所"], ["やめる", "使っている場所を見る", "削除"]]);
  assert.equal(page.activeElement, dialog()!.all("button")[0]);
  assert.deepEqual(buttons(), [true, true, true]);
  flushSync(() => pressLast(dialog()!));
  assert.deepEqual(buttons(), [false, false, false]);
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
  assert.ok(!dialog(), "Escape で閉じない");
  assert.ok(page.activeElement === field, "一覧を開いた欄に戻らない");
});

const never = () => new Promise<void>(() => {});
const confirming = { title: "削除しますか？", text: "", action: "削除", run: never, onClose() {} };
const pressLast = (dialog: FakeNode) => dialog.all("button").at(-1)!.click();

const unanswerable: Record<string, { draw: (close: () => void) => ReactNode; ask?: (dialog: FakeNode) => void }> = {
  ...Object.fromEntries(Object.entries(arrived).map(([name, draw]) => [`${name}が出た直後`, { draw }])),
  書体の選び直しに進んだ直後: { draw: arrived["使えない書体"]!, ask: pressLast },
  書体を変えている間: { draw: (close) => createElement(ReplaceFonts, { missing, answer: { step: "saving", fonts: {} }, onLeave: close, onChoose() {}, onReplace() {} }) },
  復旧している間: { draw: (close) => createElement(RecoverDialog, { unsaved, recover: never, onClose: close }), ask: pressLast },
  名前を送っている間: { draw: (close) => createElement(NameDialog, { ...naming, save: never, onClose: close }), ask: (dialog) => propsOf(dialog.all("form")[0]!).onSubmit({ preventDefault() {} }) },
  削除している間: { draw: (close) => createElement(ConfirmDialog, { ...confirming, onClose: close }), ask: pressLast },
  編集に戻れなかった保存失敗: { draw: () => saveFailed({ chosen: true, onReturn() {} }) },
};

test("どのダイアログも、答えを受けない間に Escape を続けて押しても、画面に出たままにする", (t) => {
  for (const [name, { draw, ask }] of Object.entries(unanswerable)) {
    const { dialog, isOpen, wait, press } = open(t, draw);
    if (ask) {
      wait(500);
      flushSync(() => ask(dialog()!));
    }
    for (const time of [1, 2, 3]) {
      press("Escape");
      assert.ok(isOpen(), `${name}: ${time} 回目の Escape で、ダイアログが消えた`);
    }
    t.mock.timers.reset();
  }
});

test("2 つのダイアログが重なったら、Escape は、上のダイアログだけに答える", (t) => {
  const { show, wait, press } = open(t, () => null);
  const left: string[] = [];
  const drawn = () => createElement(Fragment, null, left.includes("上") ? null : above, left.includes("下") ? null : below);
  const leave = (name: string) => () => {
    left.push(name);
    show(drawn());
  };
  const below = createElement(NameDialog, { ...naming, onClose: leave("下") });
  const above = createElement(FailureDialog, { title: "", reason: "", onClose: leave("上") });
  show(createElement(Fragment, null, null, below));
  show(drawn());
  wait(500);
  press("Escape");
  assert.deepEqual(left, ["上"]);
  press("Escape");
  assert.deepEqual(left, ["上", "下"]);
});

test("日本語の変換をやめる Escape と、ほかの操作をやめる Escape では、ダイアログを閉じない", (t) => {
  const { dialog, isOpen, press } = open(t, (close) => createElement(NameDialog, { ...naming, onClose: close }));
  press("Escape", CONVERTING);
  assert.ok(isOpen(), "変換をやめる Escape で閉じた");
  page.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
  press("Escape");
  assert.ok(isOpen(), "ほかの操作をやめる Escape で閉じた");
  press("Escape");
  assert.ok(!dialog(), "Escape で閉じない");
});

const typeInto = (name: string, value: string) => {
  const field = body.all(name).at(-1)!;
  field.focus();
  propsOf(field).onChange({ target: { value } });
  return field;
};
const openColors = () => flushSync(() => body.all("button")[0]!.click());
const read = (text: string) => text;
const shownIn = (node: FakeNode) => (node as { value?: string }).value ?? node.attributes.get("aria-valuetext");

const typing: Record<string, { field: unknown; props: object; type: () => FakeNode; typed: string }> = {
  "名前や数の欄": { field: Field, props: { value: "0", read }, type: () => typeInto("input", "120"), typed: "120" },
  "幅と高さの欄": { field: SizeField, props: { value: "0", sizing: "", options: [], read, onSizing() {} }, type: () => typeInto("input", "120"), typed: "120" },
  "文字の内容の欄": { field: LongField, props: { value: "元の文字" }, type: () => typeInto("textarea", "打った文字"), typed: "打った文字" },
  "色の 16 進の欄": {
    field: ColorField,
    props: { value: "#000000" },
    type: () => {
      openColors();
      return typeInto("input", "ff0000");
    },
    typed: "#ff0000",
  },
  "色の四角": {
    field: ColorField,
    props: { value: "#000000" },
    type: () => {
      openColors();
      const square = page.activeElement;
      propsOf(square).onKeyDown({ key: "ArrowUp", preventDefault() {} });
      return square;
    },
    typed: "#030303",
  },
};

function typeBeforeShown(t: Parameters<typeof open>[0], { field, props, type }: (typeof typing)[string], draw = arrived["保存失敗"]!) {
  const edits = editing(async () => {});
  const accepted: string[] = [];
  const refused: string[] = [];
  let revision = 6;
  const send = (value: string) => async (base: number) => {
    if (base !== revision) throw new Error("文書が変更されています");
    accepted.push(value);
    return ++revision;
  };
  const onSave = (value: string) => {
    const sent = onRefused(edits.edit(send(value)), ({ message }) => refused.push(message));
    sent.catch(() => {});
    return sent;
  };
  const panel = (dialog: ReactNode) => createElement(Fragment, null, createElement(field as typeof Field, { label: "欄", edits, onSave, ...props }), dialog);
  const { show, wait, press } = open(t, () => panel(null));
  edits.shown(5);
  const input = flushSync(type);
  const typed = shownIn(input);
  const cover = (draw: (close: () => void) => ReactNode) => show(panel(draw(() => show(panel(null)))));
  cover(draw);
  return { input, typed, accepted, refused, edits, send, show, cover, wait, press };
}

test("右の欄に打っている途中に、ほかからの変更が表示されるより先に知らせが出ても、値を送らずに残す。閉じると続きから打て、欄を離れたときに送る", async (t) => {
  const cases = Object.entries(typing).flatMap(([field, sample]) => Object.entries(arrived).map(([dialog, draw]) => ({ name: `${field}、${dialog}`, sample, draw })));
  for (const { name, sample, draw } of cases) {
    const { input, typed, accepted, refused, edits, wait, press } = typeBeforeShown(t, sample, draw);
    await new Promise(setImmediate);
    assert.deepEqual([accepted, refused], [[], []], `${name}: 知らせに焦点が移っただけで値を送った。画面がまだ知らない変更があると断られ、打った値が消える`);
    edits.shown(6);
    wait(500);
    press("Escape");
    assert.ok(page.activeElement === input, `${name}: カーソルが元の欄に戻らない`);
    assert.ok(typed, `${name}: 打った値を読めない`);
    assert.deepEqual([shownIn(input), accepted], [typed, []], `${name}: 知らせを閉じたら、打った値が欄に見えないか、欄を離れる前に送った`);
    body.focus();
    await new Promise(setImmediate);
    assert.deepEqual([accepted, refused], [[sample.typed], []], `${name}: 欄を離れても、残した値を送らない`);
    t.mock.timers.reset();
  }
});

test("知らせが出ている間に欄に残した値は、その知らせから始めた変更より先に送り、後から欄を離れても、もう一度送らない", async (t) => {
  for (const [name, sample] of Object.entries(typing)) {
    const { accepted, refused, edits, send, wait, press } = typeBeforeShown(t, sample, arrived["使えない書体"]!);
    edits.shown(6);
    await new Promise(setImmediate);
    assert.deepEqual(accepted, [], `${name}: 知らせに焦点が移っただけで値を送った`);
    await edits.edit(send("書体の選び直し"));
    const sent = [sample.typed, "書体の選び直し"];
    assert.deepEqual([accepted, refused], [sent, []], `${name}: 残した値を後から送ると、⌘Z が、先に入れた値を取り消す`);
    wait(500);
    press("Escape");
    body.focus();
    await new Promise(setImmediate);
    assert.deepEqual(accepted, sent, `${name}: 同じ値をもう一度送った`);
    t.mock.timers.reset();
  }
});

test("知らせが出ている間に、打っていた要素が画面から消えたら、待たずに値を送り、断られたら知らせる", async (t) => {
  for (const [name, sample] of Object.entries(typing)) {
    const dialog = saveFailed({});
    const { refused, show } = typeBeforeShown(t, sample, () => dialog);
    show(createElement(Fragment, null, null, dialog));
    await new Promise(setImmediate);
    assert.ok(page.querySelector("dialog[open]"), "知らせを出したまま、欄だけを消す");
    assert.deepEqual(refused, ["文書が変更されています"], name);
    t.mock.timers.reset();
  }
});

const NO_DIALOG = () => null;
const rendered = async () => {
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate);
};
const settling: Record<string, (edits: ReturnType<typeof editing>) => Promise<void>> = {
  "⌘S": (edits) => edits.save(async () => {}),
  "⌘S の保存の失敗": (edits) => edits.save(() => Promise.reject(new Error("space"))),
  終了: (edits) => edits.settle(),
};
const { "色の四角": square, ...typedFields } = typing;

test("右の欄に打っている途中に ⌘S か終了で値を確定しても、打った文字とカーソルを欄に残す。続けて打った値は、欄を離れたときに送り、欄は文書の値に戻す", async (t) => {
  for (const [name, sample] of Object.entries(typedFields))
    for (const [way, confirmed] of Object.entries(settling)) {
      const { input, typed, accepted, refused, edits, cover, wait, press } = typeBeforeShown(t, sample, NO_DIALOG);
      const { value } = sample.props as { value: string };
      edits.shown(6);
      await confirmed(edits).catch(() => {});
      edits.shown(7);
      await rendered();
      assert.deepEqual([accepted, refused], [[sample.typed], []], `${name}、${way}`);
      assert.deepEqual([page.activeElement === input, shownIn(input)], [true, typed], `${name}、${way}: 欄に、打った文字と違う文字を入れると、カーソルが動き、変換が壊れる`);

      cover(arrived["保存失敗"]!);
      wait(500);
      press("Escape");
      assert.deepEqual([page.activeElement === input, shownIn(input)], [true, typed], `${name}、${way}: 知らせを閉じた後`);

      const more = [...`${typed}`].reverse().join("");
      flushSync(() => propsOf(input).onChange({ target: { value: more } }));
      body.focus();
      await rendered();
      edits.shown(8);
      await rendered();
      assert.deepEqual([accepted, shownIn(input)], [[sample.typed, sample.typed.replace(`${typed}`, more)], value], `${name}、${way}: 続けて打った値`);
      t.mock.timers.reset();
    }
});

test("⌘S で確定した後に、何も打たずに欄を離れたら、欄を文書の値に戻す。四角と帯で選んだ色は、文書に届いたら、すぐに文書の値に戻す", async (t) => {
  for (const [name, sample] of Object.entries(typing)) {
    const { input, typed, accepted, edits } = typeBeforeShown(t, sample, NO_DIALOG);
    const { value } = sample.props as { value: string };
    edits.shown(6);
    await edits.save(async () => {});
    edits.shown(7);
    await rendered();
    assert.equal(shownIn(input) === typed, sample !== square, `${name}: 離れる前`);
    body.focus();
    await rendered();
    assert.deepEqual([shownIn(input), accepted], [sample === square ? "鮮やかさ 0%、明るさ 0%" : value, [sample.typed]], name);
    t.mock.timers.reset();
  }
});

test("⌘S で送った値と同じ値を、離れた後にもう一度打って確定したら、文書に届くまで、打った値を欄に見せておく", async (t) => {
  for (const [name, sample] of Object.entries(typedFields)) {
    const { input, typed, edits } = typeBeforeShown(t, sample, NO_DIALOG);
    edits.shown(6);
    await edits.save(async () => {});
    edits.shown(7);
    body.focus();
    await rendered();
    input.focus();
    flushSync(() => propsOf(input).onChange({ target: { value: `${typed}` } }));
    flushSync(() => body.focus());
    assert.equal(shownIn(input), typed, `${name}: 66 が 30 に戻り、また 66 になって見える`);
    await rendered();
    t.mock.timers.reset();
  }
});

test("右の欄に打っている途中の ⌘S で、値を断られたら、カーソルを欄に置いたまま、すぐに元の値に戻す", async (t) => {
  for (const [name, sample] of Object.entries(typedFields)) {
    const { input, accepted, refused, edits } = typeBeforeShown(t, sample, NO_DIALOG);
    await edits.save(async () => {});
    await rendered();
    assert.deepEqual([accepted, refused], [[], ["文書が変更されています"]], name);
    assert.deepEqual([page.activeElement === input, shownIn(input)], [true, (sample.props as { value: string }).value], name);
    t.mock.timers.reset();
  }
});

const pressDown = (input: FakeNode) => {
  propsOf(input).onMouseDown?.({ detail: 1, clientX: 40 });
  input.focus();
};
// Chrome と同じに、選んである範囲を押したときは、click の後まで、その範囲を残す
const pressIn = (input: FakeNode, selectionStart: number, selectionEnd: number, moved = 0) => {
  pressDown(input);
  const kept = input.selected;
  Object.assign(input, kept ? { selectionStart: 0, selectionEnd: 2 } : { selectionStart, selectionEnd });
  propsOf(input).onClick?.({ clientX: 40 + moved });
  if (kept) input.selected = false;
  return input.selected;
};
const pressLabel = (input: FakeNode, selectionStart: number, selectionEnd: number) => {
  body.focus();
  Object.assign(input, { selected: false, selectionStart, selectionEnd });
  propsOf(input).onClick?.({ clientX: 0 });
  input.focus();
  return input.selected;
};

test("数、名前、色の欄は、欄か項目名を押して入ると、全体を選ぶ。入った後に押したときと、ドラッグで一部を選んだときは、選び直さない。文を書く欄では、いつも選ばない", async (t) => {
  for (const [name, sample] of Object.entries(typedFields)) {
    const { input } = typeBeforeShown(t, sample, NO_DIALOG);
    const whole = sample.field !== LongField;
    body.focus();
    await rendered();
    input.selected = false;
    const entered = pressIn(input, 1, 1);
    body.focus();
    const reentered = pressIn(input, 1, 1);
    const again = pressIn(input, 1, 1);
    const labeled = pressLabel(input, 1, 1);
    const relabeled = pressLabel(input, 0, 1);
    const slid = [1, 2, 3, 4, -1, -2, -3, -4].filter((moved) => {
      body.focus();
      return pressIn(input, 0, 1, moved);
    });
    body.focus();
    input.focus();
    const tabbed = pressIn(input, 1, 1);
    assert.deepEqual({ entered, reentered, again, labeled, relabeled, slid, tabbed }, { entered: whole, reentered: whole, again: false, labeled: whole, relabeled: whole, slid: whole ? [1, 2, 3, -1, -2, -3] : [], tabbed: false }, `${name}: 選ばずに打つと、元の値につながり、X の 340 に 77 と打つと 37740 になる`);
    t.mock.timers.reset();
  }
});

test("数、名前、色の欄を押している間に知らせが出たら、知らせを閉じて戻ったときに、全体を選ぶ。押し終わっていれば選ばず、打った値があれば、続きから打てる", async (t) => {
  for (const [name, sample] of Object.entries(typedFields).filter(([, { field }]) => field !== LongField))
    for (const [way, act, whole] of [
      ["押している間", pressDown, true],
      ["ドラッグで一部を選んだ後", (input: FakeNode) => pressIn(input, 0, 1, 4), false],
      [
        "欄の外で離して、打った後",
        (input: FakeNode) => {
          pressDown(input);
          flushSync(() => propsOf(input).onChange({ target: { value: "9" } }));
        },
        false,
      ],
    ] as const) {
      const { input, cover, wait, press } = typeBeforeShown(t, sample, NO_DIALOG);
      body.focus();
      await rendered();
      act(input);
      cover(arrived["保存失敗"]!);
      wait(500);
      press("Escape");
      assert.deepEqual([page.activeElement === input, input.selected], [true, whole], `${name}、${way}`);
      t.mock.timers.reset();
    }
});

test("数、名前、色の欄は、全体を選んだ後も、2 回続けて押すと語を、止めてからドラッグすると一部を、ブラウザーに選ばせる", async (t) => {
  for (const [name, sample] of Object.entries(typedFields).filter(([, { field }]) => field !== LongField)) {
    const { input } = typeBeforeShown(t, sample, NO_DIALOG);
    body.focus();
    await rendered();
    assert.ok(pressIn(input, 1, 1), name);
    propsOf(input).onMouseDown?.({ detail: 2, clientX: 40 });
    assert.equal(input.selected, false, `${name}: WebKit は、選んだ範囲があると、2 回続けて押しても、語を選ばない`);
    const drag = new Event("dragstart", { cancelable: true });
    propsOf(input).onDragStart?.(drag);
    assert.ok(drag.defaultPrevented, `${name}: 選んだ文字を持ち運ぶドラッグになり、一部を選べない`);
    t.mock.timers.reset();
  }
});

test("⌘S の値を断られて知らせが出たら、知らせを閉じて欄に戻ったときに、戻した値の全体を選ぶ。打ち足した値があれば、選ばずに続きから打てる", async (t) => {
  for (const [name, sample] of Object.entries(typedFields).filter(([, { field }]) => field !== LongField))
    for (const more of ["", "9"]) {
      const { input, typed, edits, show, cover, wait, press } = typeBeforeShown(t, sample, NO_DIALOG);
      input.selected = false;
      const saving = edits.save(async () => {});
      if (more) flushSync(() => propsOf(input).onChange({ target: { value: `${typed}${more}` } }));
      cover(arrived["保存失敗"]!);
      await saving;
      await rendered();
      wait(500);
      press("Escape");
      const kept = more ? `${typed}${more}` : (sample.props as { value: string }).value;
      assert.deepEqual([page.activeElement === input, shownIn(input), input.selected], [true, kept, !more], `${name}、打ち足した「${more}」: 選ばずに打つと、前の値の後ろに足され、12 が 1241 になる`);
      edits.shown(6);
      body.focus();
      await rendered();
      input.selected = false;
      show(createElement(Fragment, null, createElement(sample.field as typeof Field, { label: "欄", edits, onSave: () => undefined, ...sample.props, value: sample.field === ColorField ? "#112233" : "30" }), null));
      assert.equal(input.selected, false, `${name}: 離れた後に、ほかから値が替わっても、選ばない`);
      t.mock.timers.reset();
    }
});

test("X か Y の ⌘S で、フレームがほかのフレームから出ても入っても、カーソルを同じ欄に残す", async (t) => {
  const frame = { id: "a", name: "内箱", x: 40, y: 40, width: 100, height: 100, frame: { mode: "" }, laid: false, resizable: true };
  const spoken = (node: FakeNode) => node.attributes.get("aria-label");
  for (const label of ["X", "Y"])
    for (const screen of [false, true]) {
      const edits = editing(async () => {});
      const panel = (screen: boolean) => createElement(DesignPanel, { chosen: [{ ...frame, screen }], units: 1, edits, variables: { colors: [], numbers: [] }, onChange: () => edits.edit(async () => 6), onPosition: () => edits.edit(async () => 6), ref: () => {} });
      const { show } = open(t, () => panel(screen));
      edits.shown(5);
      const input = body.all("input").find((node) => spoken(node) === label)!;
      input.focus();
      flushSync(() => propsOf(input).onChange({ target: { value: "900" } }));
      await edits.save(async () => {});
      show(panel(!screen));
      await rendered();
      assert.deepEqual([page.activeElement === input, shownIn(input)], [true, "900"], `${label}、画面の直下 ${screen} から: 欄を作り直すと、カーソルが外れ、続けて打った delete でフレームが消える。直し方: 見出しが替わっても、X のある節の key を替えない`);
      t.mock.timers.reset();
    }
});

test("項目の欄を空にした ⌘S で、その項目がなくなったら、カーソルを欄から外す。名前を直した ⌘S では、欄に残す", async (t) => {
  for (const [typed, left] of [["", ["大きさ"]], ["見た目", ["見た目", "大きさ"]]] as const) {
    const edits = editing(async () => {});
    const send = () => edits.edit(async () => 6);
    const panel = (names: readonly string[]) => createElement(AxisFields, { axes: names.map((name) => ({ name, option: "中" })), edits, onAxis() {}, onAxisName: send, onOption: send, onAdd() {} });
    const { show } = open(t, () => panel(["状態", "大きさ"]));
    edits.shown(5);
    const input = body.all("input")[1]!;
    input.focus();
    flushSync(() => propsOf(input).onChange({ target: { value: typed } }));
    await edits.save(async () => {});
    show(panel(left));
    edits.shown(6);
    await rendered();
    const inputs = body.all("input");
    assert.deepEqual([inputs.indexOf(page.activeElement), shownIn(inputs[1]!)], [typed ? 1 : -1, left[0]], `「${typed}」: 欄に残すと、続けて打った字で「大きさ」の名前が変わる`);
    t.mock.timers.reset();
  }
});

test("読めない値のまま ⌘S を押したら、何も送らず、打った文字を欄に残す。欄を離れたら、元の値に戻す", async (t) => {
  for (const [name, sample] of Object.entries(typedFields)) {
    const unreadable = { ...sample, props: { ...sample.props, ...(sample.field === LongField ? { onSave: () => undefined } : { read: () => undefined }) } };
    const { input, accepted, edits } = typeBeforeShown(t, unreadable, NO_DIALOG);
    const text = name === "色の 16 進の欄" ? "zz" : " ";
    flushSync(() => propsOf(input).onChange({ target: { value: text } }));
    await edits.save(async () => {});
    await rendered();
    assert.deepEqual([page.activeElement === input, shownIn(input), accepted], [true, text, []], name);
    body.focus();
    await rendered();
    assert.deepEqual([shownIn(input), accepted], [(sample.props as { value: string }).value, []], name);
    t.mock.timers.reset();
  }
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
  for (const dialog of [saveFailed({ chosen: true }), createElement(NameDialog, naming), createElement(ConfirmDialog, confirming)]) {
    const { buttons } = open(t, () => dialog);
    assert.deepEqual([buttons().includes(false), page.activeElement.nodeName], [false, "button"]);
    t.mock.timers.reset();
  }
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
  assert.deepEqual([!dialog(), isBack()], [true, true]);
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

test("名前を入れるダイアログは、開いたときだけ名前の全体を選ぶ。打っている途中と、断られて残ったときは、選び直さない", async (t) => {
  const { dialog } = open(t, () => createElement(NameDialog, { ...naming, failed: "名前を変えられませんでした。", save: () => Promise.reject(new Error()) }));
  const input = dialog()!.all("input")[0]!;
  assert.ok(input.selected, "開いてすぐに打つと、元の名前につながる");
  input.selected = false;
  flushSync(() => propsOf(input).onChange({ target: { value: "会計画面" } }));
  assert.deepEqual([shownIn(input), input.selected], ["会計画面", false], "打っている途中に選び直すと、続きの字で、打った名前が消える");
  propsOf(dialog()!.all("form")[0]!).onSubmit({ preventDefault() {} });
  await rendered();
  assert.deepEqual([dialog()!.all("p")[0]?.textContent, input.selected], ["名前を変えられませんでした。", false], "断られたときに選び直すと、続きの字で、打った名前が消える");
});

test("名前を入れるダイアログは、空白だけの名前では決められない", () => {
  const settled = (name: string) => !/<button type="submit"[^>]* disabled/.test(renderToStaticMarkup(createElement(NameDialog, { ...naming, name })));
  assert.deepEqual(["ボタン", "", " \u3000"].map(settled), [true, false, false]);
});
