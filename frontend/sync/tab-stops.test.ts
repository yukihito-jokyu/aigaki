import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type ESTree, parseSync } from "vite";

const frontend = join(import.meta.dirname, "..");
const hasDialog = (source: string) => /<(Modal|ArrivedDialog|dialog)\b|className="notice"/.test(source);
const isNode = (value: unknown): value is ESTree.Node => typeof value === "object" && value !== null && "type" in value;

function unreachable(file: string): string[] {
  const source = readFileSync(join(frontend, file), "utf8");
  const isRightPanel = file.startsWith("editor/panels/") && !source.includes('className="sidebar');
  const found: string[] = [];
  const visit = (node: ESTree.Node, inDialog: boolean): void => {
    const tag = node.type === "JSXElement" ? source.slice(node.openingElement.start, node.openingElement.end) : "";
    const isBesideDialog = /^JSX(Element|Fragment)$/.test(node.type) && hasDialog(source.slice(node.start, node.end));
    const here = hasDialog(tag) || /^<\w*Dialog\b/.test(tag) || (inDialog && !isBesideDialog);
    const isTarget = /^<button\b/.test(tag) ? here || (isRightPanel && /\saria-(haspopup|pressed)\b/.test(tag)) : here && /^<input\b.*\stype="radio"/s.test(tag);
    if (isTarget && !tag.includes("tabIndex={0}")) found.push(`${file}:${source.slice(0, node.start).split("\n").length}`);
    for (const child of Object.values(node).flat().filter(isNode)) visit(child, here);
  };
  for (const part of parseSync(file, source).program.body) visit(part, hasDialog(part.type === "ExportNamedDeclaration" ? source.slice(part.start, part.end) : source));
  return found;
}

test("ダイアログのボタンとラジオボタン、右の欄の値を選ぶボタンには、Mac の標準の設定のまま Tab で移れる", () => {
  const found = globSync("**/*.tsx", { cwd: frontend, exclude: ["node_modules/**", "dist/**", "bindings/**"] }).sort().flatMap(unreachable);
  assert.deepEqual(
    found,
    [],
    `Tab で移れない: ${found.join("、")}。` +
      "Mac の設定「キーボードナビゲーション」が切（標準）だと、WebKit は、tabIndex のない button とラジオボタンに Tab で移らない。Chrome では移るので、Chrome では気付けない。" +
      "調べるのは、ダイアログ（Modal、dialog、名前が Dialog で終わる部品）と、className が notice の要素の中の button と type=\"radio\" の input と、右の欄（editor/panels）の、aria-haspopup か aria-pressed の付いた button である。" +
      "直し方: 挙げた button か input に tabIndex={0} を付ける。ツールバー、一覧の行、メニューの button と、右の欄の、値を選ばない button には付けなくてよい",
  );
});
