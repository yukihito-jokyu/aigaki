import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { commandOfKey, dropSelectedText, dropStrayPresses, elementCommand, toolCommand, undoTarget } from "./commands.ts";

const vite = await createServer({
  root: join(import.meta.dirname, ".."),
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: "custom",
  logLevel: "error",
});
after(() => vite.close());

async function draw(path: string, name: string, props: object) {
  const part = (await vite.ssrLoadModule(path))[name];
  return renderToStaticMarkup(createElement(part, props));
}

const ignore = () => {};
const holding = {
  ページの右クリックのメニュー: await draw("/files/Menu.tsx", "Menu", { onClose: ignore }),
  レイヤーの右クリックのメニュー: await draw("/editor/panels/LayerMenu.tsx", "LayerMenu", { x: 0, y: 0, actions: ["duplicate", "delete"], onAct: ignore, onClose: ignore }),
  図形のメニュー: await draw("/editor/tools/ToolBar.tsx", "ShapeMenu", { current: "select", onChoose: ignore, onClose: ignore }),
  "ページとレイヤーの行のドラッグ": await draw("/editor/panels/Ghost.tsx", "Ghost", { at: {} }),
  色の画面: await draw("/editor/panels/ColorPicker.tsx", "ColorPicker", { drafting: false, onPick: ignore, onConfirm: ignore, onClose: ignore }),
  値を選ぶ一覧: await draw("/editor/panels/ChoiceList.tsx", "ChoiceList", { label: "書体", value: "", options: [], field: { current: { offsetWidth: 0 } }, onChoose: ignore, onClose: ignore }),
};
const dialog = await draw("/files/Dialogs.tsx", "ConfirmDialog", { title: "", text: "", action: "", run: ignore, onClose: ignore });
const question = { source: "codex", product: "Codex", file: { id: "a", name: "注文画面" }, place: [], level: "" };
const passing = {
  何も開いていない: "",
  AIからの確認: await draw("/files/AccessQuestion.tsx", "AccessQuestion", { question, onAnswered: ignore }),
  AIを許可した知らせ: await draw("/files/AccessQuestion.tsx", "AccessAllowed", { permission: question, onShow: ignore, onClose: ignore }),
};

const matches = (selector: string, markup: string) => {
  if (selector === ":popover-open") return markup.includes(" popover=");
  if (selector.startsWith(".")) return [...markup.matchAll(/ class="([^"]*)"/g)].some(([, names]) => names!.split(" ").includes(selector.slice(1)));
  const attribute = /^\[(\w+)=(\w+)\]$/.exec(selector);
  return markup.includes(attribute ? ` ${attribute[1]}="${attribute[2]}"` : `<${selector} `);
};
const pageWith = (markup: string) => ({
  activeElement: null,
  getSelection: () => null,
  querySelector: (selectors: string) => selectors.replace(/^:is\((.*)\)$/, "$1").split(", ").find((selector) => matches(selector, markup)) ?? null,
});

function reaching(page: Parameters<typeof elementCommand>[1], covered = false) {
  const press = (key: string, metaKey = false) => {
    const command = commandOfKey({ key, metaKey, ctrlKey: false, altKey: false, shiftKey: false });
    return elementCommand(command, page) ?? toolCommand(command, page);
  };
  return {
    keys: ["Backspace", "Delete", "r", "o", "l"].map((key) => press(key)),
    copying: ["c", "v"].map((key) => press(key, true)),
    elements: ["duplicate", "group", "ungroup"].map((command) => elementCommand(command, page)),
    others: ["Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter"].map((key) => press(key)),
    file: ["undo", "redo"].map((command) => undoTarget(command, page.activeElement, covered)),
  };
}

const none = (count: number) => Array<undefined>(count).fill(undefined);
const all = { keys: ["delete", "delete", "rectangle", "ellipse", "line"], copying: ["copy", "paste"], elements: ["duplicate", "group", "ungroup"], others: none(7), file: ["file", "file"] };

test("メニュー、色の画面、値を選ぶ一覧が開いている間と、一覧の行をドラッグしている間は、選んだ要素とツールのキーを効かせない。取り消しは効かせる", () => {
  for (const [name, markup] of Object.entries(holding)) {
    assert.deepEqual(reaching(pageWith(markup)), { keys: none(5), copying: none(2), elements: none(3), others: none(7), file: ["file", "file"] }, name);
  }
});

test("ダイアログが出ている間は、選んだ要素とツールのキーも、取り消しも効かせない", () => {
  assert.deepEqual(reaching(pageWith(dialog), true), { keys: none(5), copying: none(2), elements: none(3), others: none(7), file: none(2) });
});

test("何も開いていないときと、AI の知らせが出ているだけのときは、選んだ要素とツールのキーを効かせる", () => {
  for (const [name, markup] of Object.entries(passing)) {
    assert.deepEqual(reaching(pageWith(markup)), all, name);
  }
});

test("popover を知らない古い WebKit でも、選んだ要素とツールのキーを効かせる", () => {
  const querySelector = (selectors: string) => {
    if (selectors.replace(/:is\(.*\)/, "").includes(":popover-open")) throw new SyntaxError(selectors);
    return null;
  };
  assert.deepEqual(reaching({ activeElement: null, getSelection: () => null, querySelector }), all);
});

test("要素を選び直したら、画面の文字の選択を外す。欄で選んだ文字は外さない", () => {
  const drops = (activeElement: object | null) => {
    let emptied = 0;
    dropSelectedText({ activeElement, getSelection: () => ({ empty: () => (emptied += 1) }) } as unknown as Document);
    return emptied;
  };
  const [canvas, field] = [false, true].map((typing) => ({ matches: () => typing }));
  assert.deepEqual([drops(null), drops(canvas!), drops(field!)], [1, 1, 0]);
  const editor = readFileSync(join(import.meta.dirname, "../editor/EditorScreen.tsx"), "utf8");
  assert.deepEqual(editor.match(/.*dropSelectedText\(.*/g), ["  useEffect(() => dropSelectedText(document), [selected]);"], "右の欄の文字を選んだ後に要素を選び直しても、⌘C が文字のコピーになるか、選び直していないのに文字の選択が外れる。直し方: EditorScreen.tsx で、選んだ要素が変わったときだけ dropSelectedText を呼ぶ");
});

const part = (kind: string) => {
  const one = { closest: (kinds: string) => (kinds.split(", ").includes(kind) ? one : null) };
  return one;
};
const inside = (outer: object) => ({ closest: () => outer });

const page = new EventTarget();
dropStrayPresses(page);

function reaches(type: string, target: object, pressed: object, on = page) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, Object.getOwnPropertyDescriptors({ target, ...pressed }));
  on.dispatchEvent(event);
  return { does: !event.defaultPrevented, arrives: !event.cancelBubble };
}
const passes = { does: true, arrives: true };
const dropped = { does: false, arrives: false };
const fix =
  "2 回目の押下が、替わった先に効いた。直し方: 部品ごとに 2 回目を断らず、frontend/sync/commands.ts の dropStrayPresses で止める。frontend/App.tsx が 1 回呼び、どの画面のボタンにも効く";

test("続けて押した 2 回目からは、1 回目と同じボタンに当たったときだけ届ける", () => {
  const press = (target: object, detail: number, type = "click") => reaches(type, target, { detail });
  const [first, next, option, label, canvas] = [part("button"), part("button"), part("[role=option]"), part("label"), part("canvas")];
  const swaps: [string, object, object][] = [
    ["「解除」で行が消え、次の行の「解除」が来た", first, next],
    ["一覧の行を選んで一覧が消え、後ろのボタンが来た", option, next],
    ["ボタンが消え、後ろの選択肢が来た", first, label],
    ["何もない所を押したら、ボタンが来た", canvas, next],
    ["ダイアログのボタンが消え、後ろのキャンバスが来た", first, canvas],
  ];
  for (const [name, from, to] of swaps) {
    assert.deepEqual(press(from, 1), passes, name);
    assert.deepEqual([press(to, 2), press(to, 2, "dblclick"), press(to, 3)], [dropped, dropped, dropped], `${name}。${fix}`);
    assert.deepEqual(press(to, 1), passes, `${name}後に、改めて押した`);
  }
  for (const [name, from, to] of [["同じボタンの中の、別の絵", inside(first), inside(first)], ["キャンバス", canvas, canvas]] as const) {
    assert.deepEqual([press(from, 1), press(to, 2), press(to, 2, "dblclick"), press(to, 3)], [passes, passes, passes, passes], name);
  }
  assert.deepEqual([press(first, 1), press(next, 0)], [passes, passes], "キーボードで、別のボタンを押した");
});

test("押し続けている Enter と空白は、押し始めた欄にだけ効かせ、ボタンは 1 回だけ押す。ほかのキーは押し続けられる", () => {
  const hold = (from: object, to: object, key: string, code = key, ctrlKey = false) => {
    const first = reaches("keydown", from, { key, code, ctrlKey, repeat: false });
    return [first, reaches("keydown", to, { key, code, ctrlKey, repeat: true })].map(({ does }) => does);
  };
  const [button, field, other] = [part("button"), part("textarea"), part("input")];
  const pressing: [key: string, code?: string, ctrlKey?: boolean][] = [["Enter"], ["Enter", "NumpadEnter"], ["m", "KeyM", true], [" ", "Space"], ["\u00a0", "Space"], ["\u3000", "Space"]];
  for (const press of pressing) {
    const moved = [hold(button, button, ...press), hold(button, field, ...press), hold(field, other, ...press)];
    assert.deepEqual(moved, [[true, false], [true, false], [true, false]], `${press}。押し続けたキーが、替わった先に効いた。直し方: frontend/sync/commands.ts の dropStrayPresses で止める`);
    assert.deepEqual(hold(field, field, ...press), [true, true], `${press}。同じ欄で続けて打つ`);
  }
  for (const key of ["Tab", "ArrowDown", "z"]) assert.deepEqual(hold(button, other, key), [true, true], key);
});

test("アプリを読み込むと、どの画面のボタンでも、替わった先に当たった 2 回目を止める", async () => {
  const app = new EventTarget();
  Object.assign(globalThis, { document: Object.assign(app, { documentElement: app }) });
  await vite.ssrLoadModule("/App.tsx");
  Reflect.deleteProperty(globalThis, "document");
  assert.deepEqual([reaches("click", part("button"), { detail: 1 }, app), reaches("click", part("button"), { detail: 2 }, app)], [passes, dropped], fix);
});
