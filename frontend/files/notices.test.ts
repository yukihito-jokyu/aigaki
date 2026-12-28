import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Permission } from "../sync/access.ts";
import type { AccessNotices } from "./AccessNotices.tsx";
import type { PermissionRow } from "./AccessPage.tsx";

const vite = await createServer({
  root: join(import.meta.dirname, ".."),
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: "custom",
  logLevel: "error",
});
after(() => vite.close());

const jsx = createRequire(import.meta.url)("react/jsx-dev-runtime");
const { jsxDEV } = jsx;
let given: any;
const rows: any[] = [];
jsx.jsxDEV = (type: unknown, props: any, ...rest: unknown[]) => {
  if (props.className === "answers") given = props;
  if (props.className === "row") rows.push(props);
  if (props["aria-label"]?.includes("できること") && !props["aria-expanded"]) props.onClick();
  return jsxDEV(type, props, ...rest);
};
const parts = await vite.ssrLoadModule("/files/AccessNotices.tsx");
const page = await vite.ssrLoadModule("/files/AccessPage.tsx");

const question = (source: string): Permission => ({ source, product: "Codex", file: { id: "a", name: "注文画面" }, place: ["店", "購入"], level: "" });

function show(...questions: Permission[]) {
  const props: ComponentProps<typeof AccessNotices> = { permissions: { questions, decided: null, sequence: 0 }, onAllowed() {}, onShow() {} };
  const shown = renderToStaticMarkup(createElement(parts.AccessNotices as typeof AccessNotices, props));
  const buttons = shown.match(/<button.*?<\/button>/g) ?? [];
  const pressable = (button = "") => !/^<button[^>]* disabled/.test(button);
  return { bell: pressable(buttons[0]), count: buttons[0]?.match(/<b>(.*)<\/b>/)?.[1], answers: buttons.slice(1).map(pressable), answersStyle: shown.match(/class="answers"(.*?)>/)?.[1] };
}

test("出たばかりの確認は、「許可しない」も「許可する」も押せない", () => {
  assert.deepEqual(show(question("codex")).answers, [false, false]);
});

test("答えられない間にマウスで押し始めても、答えのボタンを押したことにしない", () => {
  assert.equal(show(question("codex")).answersStyle, ' style="pointer-events:none"');
});

test("答えのボタンは、続けて押した 2 回目を受け取らない", () => {
  show(question("codex"));
  const stopped = [0, 1, 2].map((detail) => {
    let stops = false;
    given.onClickCapture({ detail, stopPropagation: () => (stops = true) });
    return stops;
  });
  assert.deepEqual(stopped, [false, false, true]);
});

test("答えのボタンは、押し続けている Enter を受け取らない", () => {
  show(question("codex"));
  const stopped = [false, true].map((repeat) => {
    let stops = false;
    given.onKeyDown({ key: "Enter", code: "Enter", ctrlKey: false, repeat, preventDefault: () => (stops = true) });
    return stops;
  });
  assert.deepEqual(stopped, [false, true]);
});

test("AI 接続の「編集可」と「閲覧のみ」は、続けて押した 2 回目を受け取らない", () => {
  const chosen: string[] = [];
  const props: ComponentProps<typeof PermissionRow> = { permission: { ...question("codex"), level: "readOnly" }, onChange: (level) => chosen.push(level), onRevoke() {} };
  renderToStaticMarkup(createElement(page.PermissionRow as typeof PermissionRow, props));
  for (const detail of [0, 1, 2]) for (const row of rows) row.onClick({ detail });
  assert.deepEqual(chosen, ["editable", "readOnly", "editable", "readOnly"]);
});

test("開いたメニューと、色を選ぶ画面は、確認より手前に出し、AI 接続の「できること」のメニューは後ろに出す", () => {
  const css = readFileSync(join(import.meta.dirname, "../app.css"), "utf8");
  const height = (name: string) => Number(css.match(new RegExp(`^\\.${name} {[^}]*z-index: (\\d+);`, "m"))?.[1]);
  assert.deepEqual([height("menu") > height("notice"), height("picker") > height("notice"), height("level .menu") < height("notice")], [true, true, true]);
});

test("通知のボタンは、答えていない確認の数を出し、確認がなければ押せない", () => {
  assert.deepEqual(show(), { bell: false, count: undefined, answers: [], answersStyle: undefined });
  const shown = show(question("codex"), question("claude"));
  assert.deepEqual([shown.bell, shown.count], [true, "2"]);
});
