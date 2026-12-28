import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { element, file, rectangle } from "../tools/sample.ts";
import { componentsOf, dragBy, dragOn, placesLabel } from "./components.ts";

const instance = (component: string, hidden = false) => element(0, 0, 0, 0, { hidden, instance: { component, choice: null, texts: null } });
const original = (id: string, component: string) => ({ id, name: component === "a" ? "ボタン" : "バッジ", mode: "", children: ["dot"], component });

test("部品ごとに、ファイルの中の置いた部品をすべて数える。ほかのページ、フレームの中、非表示も数え、なければ「未使用」にする", () => {
  const elements = { screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["inside"] }), inside: instance("a"), top: instance("a"), away: instance("a", true), dot: element(0, 0, 1, 1, rectangle()) };
  const document = file(elements, [], {
    pages: [{ id: "page", name: "", mode: "", children: ["screen", "top"] }, { id: "other", name: "", mode: "", children: ["away"] }, original("one", "a"), original("two", "b")],
  });
  const components = componentsOf(document);
  assert.deepEqual(components, [{ id: "a", name: "ボタン", places: 3 }, { id: "b", name: "バッジ", places: 0 }]);
  assert.deepEqual(components.map(({ places }) => placesLabel(places)), ["3か所", "未使用"]);
});

test("部品の行は、どの向きへも少し動かすとドラッグになる。ボタンを離したか、ダイアログが出たか、部品がなくなったら、やめる", () => {
  const press = { id: "a", from: { clientX: 50, clientY: 60 }, moved: false };
  const at = (clientX: number, clientY: number, buttons = 1) => dragBy(press, { buttons, clientX, clientY });
  assert.deepEqual([at(50, 63), at(46, 60), at(50, 64)].map((drag) => drag?.moved), [false, true, true]);
  assert.equal(dragBy({ ...press, moved: true }, { buttons: 1, clientX: 50, clientY: 60 })!.moved, true, "元の所へ戻しても、ドラッグのまま");
  assert.deepEqual([at(90, 60, 0), dragBy(undefined, { buttons: 1, clientX: 90, clientY: 60 })], [undefined, undefined]);
  const components = [{ id: "a", name: "ボタン", places: 0 }];
  assert.deepEqual([dragOn(press, components, false), dragOn(press, components, true), dragOn(press, [], false)], [press, undefined, undefined]);
});

const linesOf = (path: string, wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, path), "utf8")
    .split("\n")
    .filter((line) => wanted.test(line))
    .map((line) => line.trim());

test("編集画面は、原本を除いてページを並べ、レイヤーと部品をタブで切り替える。打った名前で登録し、選んだ部品をまとめて解除する", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /pages=|listing [=&]|onDrop=|registerComponent\(|detachInstances\(|detachable\(|setMenu\(\{|onDetach=/), [
    "const instances = detachable(layers, selected);",
    "save: (name) => edits.confirmThenEdit((revision) => registerComponent(fileId, revision, ids[0]!, crypto.randomUUID(), crypto.randomUUID(), name)),",
    "return send((revision) => detachInstances(fileId, revision, ids));",
    "const linked = detachable(layers, ids);",
    "setMenu({ ids: linked.length > 0 ? linked : menuTargets(file!.document, pieces, ids), x, y });",
    "pages={withoutOriginals(pages)}",
    '<button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>',
    '<button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>',
    '<Activity mode={listing === "layers" ? "visible" : "hidden"}>',
    '{listing === "components" && (',
    "<ComponentList components={file ? componentsOf(file.document) : []} covered={covered || !!refused} onDrop={(id, at) => dropping.current?.(id, at)} />",
    "onDetach={instances.length > 0 ? () => act(\"detach\", instances) : undefined}",
  ]);
  assert.deepEqual(linesOf("LayerMenu.tsx", /"(register|detach)"/), ['{ action: "register", label: "共通部品に登録" },', '{ action: "detach", label: "連動を解除" },']);
  assert.deepEqual(linesOf("InstanceFields.tsx", /onClick=/), ['<button type="button" className="button quiet" onClick={onDetach}>']);
});

test("部品のドラッグは、左ボタンだけで始め、通知が途切れたらやめる。ドラッグ中の Escape は、ほかの処理より先に受ける", () => {
  assert.deepEqual(linesOf("ComponentList.tsx", /onEscape\(|event\.button|onPointerCancel/), [
    "useEffect(() => onEscape(moving, window, () => setPressed(undefined), true), [moving]);",
    "if (event.button !== 0 || event.ctrlKey) return;",
    "onPointerCancel={() => setPressed(undefined)}",
  ]);
});
