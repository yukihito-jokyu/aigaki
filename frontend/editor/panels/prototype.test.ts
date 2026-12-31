import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Click, Element } from "../../render/document.ts";
import { element, file, rectangle } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import type { Changes } from "../tools/texts.ts";
import { screensFor } from "./prototype.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const jsx = createRequire(import.meta.url)("react/jsx-dev-runtime");
const { jsxDEV } = jsx;
let made: (type: any, props: any) => void = () => {};
jsx.jsxDEV = (type: unknown, props: any, ...rest: unknown[]) => {
  made(type, props);
  return jsxDEV(type, props, ...rest);
};

const { PrototypeFields } = await vite.ssrLoadModule("/editor/panels/PrototypeFields.tsx");
const { MIXED } = await vite.ssrLoadModule("/editor/panels/values.ts");
const { DesignPanel } = await vite.ssrLoadModule("/editor/panels/DesignPanel.tsx");

const screen = (name: string, children: string[] = [], more: Partial<Element> = {}) => element(0, 0, 99, 99, { name, frame: { mode: "" }, children, ...more });
const button = (click?: Click) => element(1, 1, 9, 9, { name: "ボタン", ...rectangle(), click });
const move = (frame: string, more: Partial<Click> = {}): Click => ({ frame, effect: "fade", seconds: 0.2, ...more });

const book = (more: { [id: string]: Element } = {}) =>
  file(
    {
      login: screen("ログイン", ["press", "again", "card"]),
      press: button(),
      again: button(),
      card: screen("カード", ["deep"]),
      deep: button(),
      home: screen("ホーム"),
      hidden: screen("下書き", [], { hidden: true }),
      shape: element(0, 0, 9, 9, { name: "四角", ...rectangle() }),
      menu: screen("メニュー"),
      ...more,
    },
    [],
    { pages: [{ id: "first", name: "前のページ", mode: "", children: ["menu"] }, { id: "here", name: "いまのページ", mode: "", children: ["login", "home", "hidden", "shape"] }] },
  );

const choose = (document: ReturnType<typeof book>, ids: string[]) => chosenOf(document, document.pages![1], piecesOf(document, document.pages![1]), ids);

const HOME = { value: "home", name: "ホーム" };
const MENU = { value: "menu", name: "メニュー", note: "前のページ" };

test("移動先には、いまのページ、ほかのページの順に、直下の見える画面だけを並べ、ほかのページには名前を添える。選んだ要素がどれも中にある画面は出さず、いまの移動先は、非表示でも、画面の中でも出す", () => {
  const listed = (ids: string[], more?: { [id: string]: Element }) => {
    const document = book(more);
    return screensFor(document, document.pages![1]!, choose(document, ids)).screens;
  };
  const LOGIN = { value: "login", name: "ログイン" };
  assert.deepEqual([listed(["press"]), listed(["press", "deep"]), listed(["login"])], Array(3).fill([HOME, MENU]));
  assert.deepEqual([listed(["shape"]), listed(["press", "shape"])], Array(2).fill([LOGIN, HOME, MENU]));
  const linked = { press: button(move("hidden")), again: button(move("card")), deep: button(move("menu")) };
  assert.deepEqual(listed(["press", "again", "deep"], linked), [HOME, MENU, { value: "hidden", name: "下書き" }, { value: "card", name: "カード" }]);
  assert.deepEqual(listed(["press"], { press: button(move("away")), menu: screen("メニュー", ["away"]), away: screen("奥") }), [HOME, MENU, { value: "away", name: "奥", note: "前のページ" }]);
  assert.deepEqual(listed(["press"], { home: screen("ホーム", [], { hidden: true }), menu: screen("メニュー", [], { hidden: true }) }), []);
});

test("付けた直後の移動先は、選んだ要素のどれも入っていない最初の画面にする。そういう画面がなければ、一覧の最初にする", () => {
  const first = (ids: string[], more?: { [id: string]: Element }) => {
    const document = book(more);
    return screensFor(document, document.pages![1]!, choose(document, ids)).first;
  };
  const home = screen("ホーム", ["back"]);
  const inBoth = { home, back: button() };
  assert.deepEqual([first(["press"]), first(["shape"]), first(["press", "shape"])], ["home", "login", "home"]);
  assert.deepEqual([first(["press", "back"], inBoth), first(["back", "deep"], inBoth), first(["back"], inBoth)], ["menu", "menu", "login"]);
  const none = { ...inBoth, menu: screen("メニュー", [], { hidden: true }) };
  assert.deepEqual([first(["press", "back"], none), first(["press", "back"], { ...none, press: button(move("hidden")) })], ["login", "login"]);
  assert.equal(first(["press"], { home: screen("ホーム", [], { hidden: true }), menu: none.menu }), undefined);
});

function shown(clicks: { [id: string]: Click | undefined }, more: object = {}, latest = clicks) {
  const chosenIn = (clicks: { [id: string]: Click | undefined }) => choose(book(Object.fromEntries(Object.entries(clicks).map(([id, click]) => [id, button(click)]))), Object.keys(clicks));
  const sent: Changes[] = [];
  const fields = new Map<string, any>();
  made = (type, props) => {
    const name = props["aria-label"] ?? props.label;
    if (["Choice", "Field", "Segments"].includes(type.name) || props.className === "icon") fields.set(name, props);
  };
  const onLatest = (changesOf: (now: unknown) => Changes) => (sent.push(changesOf(chosenIn(latest))), Promise.resolve(1));
  const onChange = (changes: Changes) => (sent.push(changes), Promise.resolve(1));
  const markup = renderToStaticMarkup(createElement(PrototypeFields, { chosen: chosenIn(clicks), screens: [MENU, HOME], first: "home", edits: { draft: () => ({}) }, onLatest, onChange, ...more }));
  made = () => {};
  const change = (label: string, value: unknown) => {
    const { onChoose, onSave } = fields.get(label);
    (onChoose ?? onSave)(value);
    return sent.at(-1);
  };
  const press = (label: string) => (fields.get(label).onClick(), sent.at(-1));
  return { markup, fields, change, press, labels: [...fields.keys()], values: [...fields.values()].flatMap(({ value }) => (value === undefined ? [] : [value])) };
}

const [ADD, REMOVE] = ["押したときの動作を付ける", "押したときの動作を外す"];
const CLOSE: Click = { frame: null, overlay: false, effect: "slide", seconds: 1 };

test("「＋」で、最初の画面へ、フェード 0.2 秒で移動する動作を付け、「−」で外す。移動先になる画面がなければ、押せないようにし、わけを書く", () => {
  const added = { frame: "home", overlay: false, effect: "fade", seconds: 0.2 };
  const none = shown({ press: undefined, again: undefined });
  assert.deepEqual([none.labels, none.fields.get(ADD).disabled], [[ADD], false]);
  assert.deepEqual(none.press(ADD), { press: { click: added }, again: { click: added } });
  assert.deepEqual(shown({ press: move("menu"), again: undefined }).press(REMOVE), { press: { noClick: true }, again: { noClick: true } });
  const alone = shown({ press: undefined }, { screens: [], first: undefined });
  assert.equal(alone.fields.get(ADD).disabled, true);
  assert.match(alone.markup, /画面をもう1つ作ると、付けられます。/);
  assert.doesNotMatch(none.markup, /画面をもう1つ作ると/);
});

test("動作ごとに、要る欄だけを出す。重ねるときは後ろの画面が動かないことを書き、閉じるときは移動先を、即時のときは時間を出さない", () => {
  const cases: [Click, string[], unknown[], boolean][] = [
    [move("home"), [REMOVE, "動作", "移動先", "動きの見せ方", "時間（秒）"], ["move", "home", "fade", 0.2], false],
    [move("menu", { overlay: true, effect: "slide", seconds: 1.5 }), [REMOVE, "動作", "重ねる画面", "動きの見せ方", "時間（秒）"], ["overlay", "menu", "slide", 1.5], true],
    [CLOSE, [REMOVE, "動作", "動きの見せ方", "時間（秒）"], ["close", "slide", 1], false],
    [move("home", { effect: "instant" }), [REMOVE, "動作", "移動先", "動きの見せ方"], ["move", "home", "instant"], false],
  ];
  for (const [click, labels, values, still] of cases) {
    const { markup, ...panel } = shown({ press: click });
    assert.deepEqual([panel.labels, panel.values, markup.includes("開いている間、後ろの画面は動きません。")], [labels, values, still]);
  }
  const { fields } = shown({ press: move("home") });
  assert.deepEqual(fields.get("動作").options.map(({ name }: { name: string }) => name), ["画面へ移動", "上に重ねて開く", "重ねた画面を閉じる"]);
  assert.deepEqual(fields.get("動きの見せ方").options.map(({ value, name }: any) => [value, name]), [["instant", "即時"], ["fade", "フェード"], ["slide", "スライド"]]);
});

test("欄を変えると、最新の文書の動作の、その欄だけを変えて、丸ごと送る。移動先と見せ方が違う要素を一緒に選んでも、ほかの欄はそろえない", () => {
  const one = move("home");
  const other = move("menu", { overlay: true, effect: "slide", seconds: 3 });
  const both = { press: one, again: other };
  const change = (label: string, value: unknown, latest?: { [id: string]: Click | undefined }) => shown(both, {}, latest).change(label, value);
  const sentBoth = (first: Click, second: Click) => ({ press: { click: first }, again: { click: second } });
  assert.deepEqual(change("動きの見せ方", "instant"), sentBoth({ ...one, effect: "instant" }, { ...other, effect: "instant" }));
  assert.deepEqual(change("時間（秒）", 0.5), sentBoth({ ...one, seconds: 0.5 }, { ...other, seconds: 0.5 }));
  assert.deepEqual(change("移動先", "menu"), sentBoth({ ...one, frame: "menu" }, { ...other, frame: "menu" }));
  assert.deepEqual(change("動作", "overlay"), sentBoth({ ...one, overlay: true }, other));
  assert.deepEqual(change("動作", "move"), sentBoth({ ...one, overlay: false }, { ...other, overlay: false }));
  assert.deepEqual(change("動作", "close"), sentBoth({ ...one, frame: null, overlay: false }, { ...other, frame: null, overlay: false }));
  const moved = { press: { ...one, frame: "menu" }, again: undefined };
  assert.deepEqual(change("時間（秒）", 0.5, moved), { press: { click: { ...moved.press, seconds: 0.5 } } }, "いま外れた動作は、付け直さない");
  assert.deepEqual(change("動きの見せ方", "slide", moved), { press: { click: { ...moved.press, effect: "slide" } } });
  assert.deepEqual(change("動作", "overlay", { ...moved, again: other }), { press: { click: { ...moved.press, overlay: true } }, again: { click: other } });
  assert.deepEqual(change("移動先", "menu", { press: CLOSE, again: other }), { again: { click: { ...other, frame: "menu" } } }, "いま閉じる動作に変わった要素には、移動先を付けない");
  assert.deepEqual(shown({ press: CLOSE }).change("動作", "move"), { press: { click: { ...CLOSE, frame: "home", overlay: false } } });
  assert.deepEqual(shown({ press: undefined, again: one }).change("動作", "overlay"), { press: { click: { ...one, overlay: true } }, again: { click: { ...one, overlay: true } } });
});

test("複数を選ぶと、違う値を「-」にする。動作のない要素が混ざれば動作の欄だけを出し、閉じる動作が混ざれば移動先を出さない", () => {
  const mixed = shown({ press: move("home"), again: move("menu", { overlay: true, effect: "slide", seconds: 3 }) });
  assert.deepEqual([mixed.labels, mixed.values], [[REMOVE, "動作", "移動先", "動きの見せ方", "時間（秒）"], Array(4).fill(MIXED)]);
  const some = shown({ press: undefined, again: move("home") });
  assert.deepEqual([some.labels, some.values], [[REMOVE, "動作"], [MIXED]]);
  assert.deepEqual(shown({ press: move("home"), again: CLOSE }).labels, [REMOVE, "動作", "動きの見せ方", "時間（秒）"]);
});

test("選べる画面がなくなっても、閉じる動作は選べ、移動と重ねる動作は選べない", () => {
  const { fields } = shown({ press: CLOSE }, { screens: [], first: undefined });
  assert.deepEqual(fields.get("動作").options.map(({ disabled }: { disabled: boolean }) => disabled), [true, true, false]);
});

test("フレームだけを選ぶと、スクロールを、しない、縦、横から選べる。ほかの要素が混ざると出さない", () => {
  const document = book({ home: screen("ホーム", [], { frame: { mode: "", scroll: "vertical" } }), login: screen("ログイン", ["card"]), card: screen("カード", [], { frame: { mode: "", scroll: "horizontal" } }) });
  const scrolls = (...ids: string[]) => shown({}, { chosen: choose(document, ids) });
  assert.deepEqual([["login"], ["home"], ["card"], ["home", "card"]].map((ids) => scrolls(...ids).fields.get("スクロール").value), ["", "vertical", "horizontal", MIXED]);
  assert.deepEqual(scrolls("home").fields.get("スクロール").options.map(({ value, name }: any) => [value, name]), [["", "しない"], ["vertical", "縦"], ["horizontal", "横"]]);
  assert.deepEqual(scrolls("home", "card").change("スクロール", ""), { home: { scroll: "" }, card: { scroll: "" } });
  assert.equal(scrolls("home", "shape").fields.has("スクロール"), false);
});

test("ポインターを重ねたときの欄は、組み合わせがある部品を選んだときだけ出す。中身が見えない部品だけを選んでも出す", () => {
  const hover = { label: "状態", value: "", options: [{ value: "", name: "変えない" }], onChoose() {} };
  assert.deepEqual(shown({ press: undefined }, { hover }).labels.sort(), [ADD, "状態"].sort());
  assert.deepEqual(shown({}, { hover }).labels, ["状態"]);
  assert.deepEqual(shown({}).markup, "<p>画面や要素を選ぶと、ここに設定が出ます。</p>");
});

test("右の欄は、「デザイン」と「プロトタイプ」を、上のタブで切り替える。変数の設定が出ている間は、タブを出さない", () => {
  const document = book();
  const drawn = (props: object) => {
    const pressed: boolean[] = [];
    const tabs: (() => void)[] = [];
    made = (type, props) => type === "button" && props["aria-pressed"] !== undefined && ["デザイン", "プロトタイプ"].includes(props.children) && tabs.push(props.onClick);
    const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen: choose(document, ["press"]), units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, onPrototype: (shown: boolean) => pressed.push(shown), ...props }));
    made = () => {};
    for (const press of tabs) press();
    return [[...markup.matchAll(/aria-pressed="(\w+)">(デザイン|プロトタイプ)</g)].map(([, on, name]) => `${name} ${on}`), pressed, markup.includes("位置"), markup.includes("動きの欄")];
  };
  const prototype = createElement("p", {}, "動きの欄");
  assert.deepEqual(drawn({}), [["デザイン true", "プロトタイプ false"], [false, true], true, false]);
  assert.deepEqual(drawn({ prototype }), [["デザイン false", "プロトタイプ true"], [false, true], false, true]);
  assert.deepEqual(drawn({ chosen: [], variable: createElement("p", {}, "変数") }), [[], [], false, false]);
});

test("編集画面は、タブを、選ぶ要素やページを替えても残し、「プロトタイプ」の間だけ、欄と矢印を出す。動作は最新の文書から作って送る", () => {
  const lines = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim());
  assert.deepEqual(lines.filter((line) => /rototyping/.test(line)), ["const [prototyping, setPrototyping] = useState(false);", "linked={prototyping}", "prototyping && file && page && !variable ? (", "onPrototype={setPrototyping}"]);
  const at = lines.indexOf("<PrototypeFields");
  assert.deepEqual(lines.slice(at + 1, at + 8), [
    "key={selected.join()}",
    "chosen={chosenElements}",
    "{...screensFor(file.document, page, chosenElements)}",
    "hover={hovers && { ...hovers, onChoose: chooseVariant(hoveredFor) }}",
    "edits={edits}",
    "onChange={changeEach}",
    "onLatest={changeLatest}",
  ]);
});
