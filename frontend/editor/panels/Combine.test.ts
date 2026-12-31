import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { CombineFields } = await vite.ssrLoadModule("/editor/panels/Combine.tsx");

const buttonsIn = (markup: string) => [...markup.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, about, inside]) => [inside!.replace(/<svg.*<\/svg>/, ""), about!.includes("disabled")]);
const pressed = (props: object): string[] => {
  const did: string[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    const { type, props } = Object(node) as ReactElement<{ children?: unknown; onClick?: () => void }>;
    if (type === "button") props.onClick!();
    if (props) visit(props.children);
  };
  visit(CombineFields({ ...props, onCombine: (how: string) => did.push(how), onSeparate: (id: string) => did.push(`戻す ${id}`) }));
  return did;
};

test("「形を合わせる」に、名前の付いた 4 つのボタンを出す。合わせられないときは、押せなくして理由を出す。合わせた形では、「元の2つに戻す」だけを出す", () => {
  const shown = (props: object) => renderToStaticMarkup(createElement(CombineFields, props));
  const names = ["結合", "型抜き", "交差", "除外"];
  assert.deepEqual(buttonsIn(shown({})), names.map((name) => [name, false]));
  assert.deepEqual(buttonsIn(shown({ refused: "理由" })), names.map((name) => [name, true]));
  assert.deepEqual([shown({ refused: "理由" }).includes("<p>理由</p>"), shown({}).includes("<p>")], [true, false]);
  assert.deepEqual(buttonsIn(shown({ separates: "a" })), [["元の2つに戻す", false]]);
  assert.deepEqual([pressed({}), pressed({ separates: "a" })], [["unite", "subtract", "intersect", "exclude"], ["戻す a"]]);
});

const linesOf = (path: string, from: string, to: string) => {
  const source = readFileSync(join(import.meta.dirname, path), "utf8");
  return source.slice(source.indexOf(from), source.indexOf(to)).trim().split("\n").map((line) => line.trim());
};

test("編集画面は、描画の部品が使えるときだけ、最新の文書で計算してから 1 回だけ送り、作った要素を選ぶ。断られたら、前の選択に戻す", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", "const combine = ", "const placeLayers = "), [
    "const combine = (how: Combining) => {",
    "const ids = chosenElements.map(({ id }) => id);",
    "const as = crypto.randomUUID();",
    "const placed = [as];",
    'const name = numbered("合わせた形", [...layers.values()].map(({ element }) => element.name));',
    "flushSync(() => setSelected(placed));",
    "const send = onLaid(async ({ document, revision }, rects) => {",
    "const engine = await loadEngine();",
    "const shape = combinationOf(document, pageOf(document, page?.id), ids, how);",
    "return combineElements(fileId, revision, { ...shape, as, name }, rects, staysFrom(document, ids, engine));",
    "});",
    "change(send, NOT_COMBINED).catch(() => setSelected(selectionBefore(placed, selected)));",
    "};",
    "const separate = (id: string) => {",
    "const [back, front] = [crypto.randomUUID(), crypto.randomUUID()];",
    "const placed = [back, front];",
    "flushSync(() => setSelected(placed));",
    "change(async (revision) => separateElement(fileId, revision, id, back, front, await laidAt(revision)), NOT_SEPARATED).catch(() => setSelected(selectionBefore(placed, selected)));",
    "};",
  ]);
  const panel = readFileSync(join(import.meta.dirname, "DesignPanel.tsx"), "utf8");
  assert.ok(panel.includes("const combinable = path ? undefined : combinableOf(chosen);"), "点を編集している間は出さない");
  assert.ok(panel.includes("{combinable && <CombineFields {...combinable} {...combine} />}"));
});
