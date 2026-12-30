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
const drawn: { type: any; props: any; key: unknown }[] = [];
jsx.jsxDEV = (type: unknown, props: any, key: unknown, ...rest: unknown[]) => {
  drawn.push({ type, props, key });
  if (props["aria-label"]?.includes("できること") && !props["aria-expanded"]) props.onClick();
  return jsxDEV(type, props, key, ...rest);
};
const parts = await vite.ssrLoadModule("/files/AccessNotices.tsx");
const { AccessQuestion } = await vite.ssrLoadModule("/files/AccessQuestion.tsx");
const { AccessPage, PermissionRow } = await vite.ssrLoadModule("/files/AccessPage.tsx");

const question = (source: string, id = "a"): Permission => ({ source, product: "Codex", file: { id, name: "注文画面" }, place: ["店", "購入"], level: "" });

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
  drawn.length = 0;
  show(question("codex"));
  const answers = drawn.find(({ props }) => props.className === "answers")!.props;
  const stopped = [0, 1, 2, 3].map((detail) => {
    let stops = false;
    answers.onClickCapture?.({ detail, stopPropagation: () => (stops = true) });
    return stops;
  });
  assert.deepEqual(stopped, [false, false, true, true], "ダブルクリックの 2 回目で、読む前に答えてしまう。直し方: AccessQuestion.tsx の answers で、2 回目からの click を止める");
});

test("次の確認に替わったら、前の確認のボタンを使い回さない", () => {
  const questions = [question("claude"), question("claude", "b"), question("codex")];
  const key = (...shown: Permission[]) => {
    drawn.length = 0;
    show(...shown);
    return drawn.find(({ type }) => type === AccessQuestion)!.key;
  };
  assert.equal(key(...questions), key(questions[0]!), "後に届いた確認が増えても、出ている確認は作り直さない");
  assert.equal(new Set(questions.map((one) => key(one))).size, 3);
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

test("AI 接続の行は、選んだ値と「解除」を渡す。上の行が消えても、残った行のボタンを使い回さない", () => {
  const [first, second] = ["claude", "codex"].map((source) => ({ ...question(source), level: "readOnly" }));
  const keys = (...decided: Permission[]) => {
    drawn.length = 0;
    renderToStaticMarkup(createElement(AccessPage, { latest: { status: "ready", value: { questions: null, decided, sequence: 0 } } }));
    return drawn.filter(({ type }) => type === PermissionRow).map(({ key }) => key);
  };
  assert.deepEqual(keys(second!), keys(first!, second!).slice(1));
  const done: string[] = [];
  drawn.length = 0;
  renderToStaticMarkup(createElement(PermissionRow, { permission: first, onChange: (level: string) => done.push(level), onRevoke: () => done.push("解除") }));
  for (const { props } of drawn) if (props.className === "row" || props.className === "button revoke") props.onClick();
  assert.deepEqual(done.slice(-3), ["editable", "readOnly", "解除"]);
});
