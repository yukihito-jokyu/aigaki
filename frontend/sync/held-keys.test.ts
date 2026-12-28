import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { commandOfKey, dropSelectedText, elementCommand, toolCommand, undoTarget } from "./commands.ts";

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
