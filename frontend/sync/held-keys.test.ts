import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { commandOfKey, elementCommand, toolCommand, undoTarget } from "./commands.ts";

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
  "値を選ぶ一覧（popover）": '<div popover="auto"></div>',
};
const question = { source: "codex", product: "Codex", file: { id: "a", name: "注文画面" }, place: [], level: "" };
const passing = {
  何も開いていない: "",
  AIからの確認: await draw("/files/AccessQuestion.tsx", "AccessQuestion", { question, onAnswered: ignore }),
  AIを許可した知らせ: await draw("/files/AccessQuestion.tsx", "AccessAllowed", { permission: question, onShow: ignore, onClose: ignore }),
};

const matches = (selector: string, markup: string) => {
  if (selector === ":popover-open") return markup.includes(" popover=");
  if (selector.startsWith(".")) return [...markup.matchAll(/ class="([^"]*)"/g)].some(([, names]) => names!.split(" ").includes(selector.slice(1)));
  const [, name, value] = /^\[(\w+)=(\w+)\]$/.exec(selector)!;
  return markup.includes(` ${name}="${value}"`);
};
const pageWith = (markup: string) => ({
  activeElement: null,
  querySelector: (selectors: string) => selectors.replace(/^:is\((.*)\)$/, "$1").split(", ").find((selector) => matches(selector, markup)) ?? null,
});

function reaching(page: Parameters<typeof elementCommand>[1]) {
  const press = (key: string) => {
    const command = commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
    return elementCommand(command, page) ?? toolCommand(command, page, true);
  };
  return {
    keys: ["Backspace", "Delete", "r", "o", "l"].map(press),
    elements: ["duplicate", "group", "ungroup"].map((command) => elementCommand(command, page)),
    others: ["Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter"].map(press),
    file: ["undo", "redo"].map((command) => undoTarget(command, page.activeElement)),
  };
}

const none = (count: number) => Array<undefined>(count).fill(undefined);
const all = { keys: ["delete", "delete", "rectangle", "ellipse", "line"], elements: ["duplicate", "group", "ungroup"], others: none(7), file: ["file", "file"] };

test("メニュー、色の画面、値を選ぶ一覧が開いている間と、一覧の行をドラッグしている間は、選んだ要素とツールのキーを効かせない。取り消しは効かせる", () => {
  for (const [name, markup] of Object.entries(holding)) {
    assert.deepEqual(reaching(pageWith(markup)), { keys: none(5), elements: none(3), others: none(7), file: ["file", "file"] }, name);
  }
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
  assert.deepEqual(reaching({ activeElement: null, querySelector }), all);
});
