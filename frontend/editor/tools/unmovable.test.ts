import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { element, file, layout, rectangle } from "./sample.ts";
import { piecesOf } from "./selection.ts";
import { arrangedInVain, fading, labelAt, reasonFor } from "./unmovable.ts";

const flow = (children: string[], more: Partial<Element> = {}) => ({ frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children, ...more });

const lists = (change: { [id: string]: Partial<Element> } = {}) => {
  const elements = {
    outer: element(0, 0, 400, 600, flow(["list", "card"], { name: "画面" })),
    list: element(0, 0, 300, 200, flow(["one", "two"], { name: "一覧" })),
    one: element(0, 0, 100, 40, rectangle()),
    two: element(0, 0, 100, 40, rectangle()),
    card: element(0, 0, 300, 200, { frame: { mode: "" }, children: ["inside", "group"], name: "カード" }),
    inside: element(20, 20, 40, 40, rectangle()),
    group: element(100, 20, 0, 0, { group: {}, children: ["dot"] }),
    dot: element(0, 0, 40, 40, rectangle()),
    free: element(500, 0, 40, 40, rectangle()),
  };
  const document = laidOut(file(Object.fromEntries(Object.entries(elements).map(([id, row]) => [id, { ...row, ...change[id] }])), ["outer", "free"]));
  return [document, piecesOf(document, document.pages![0])] as const;
};

test("動かせない理由には、すぐ外の自動配置のフレームの名前と、そのフレームに並んだ要素の枠を使う", () => {
  const [document, pieces] = lists();
  assert.deepEqual(reasonFor(document, pieces, ["one"]), { frame: "list", name: "一覧", box: { x: 20, y: 20, width: 100, height: 40 } });
  assert.deepEqual(reasonFor(document, pieces, ["one", "two"]), { frame: "list", name: "一覧", box: { x: 20, y: 20, width: 100, height: 90 } });
  assert.deepEqual(reasonFor(document, pieces, ["list"]), { frame: "outer", name: "画面", box: { x: 10, y: 10, width: 300, height: 200 } }, "二重の自動配置の、内側のフレーム");
  assert.deepEqual(reasonFor(document, pieces, ["one", "card"])?.box, { x: 20, y: 20, width: 100, height: 40 }, "ほかのフレームに並んだ要素は囲まない");
  assert.deepEqual(reasonFor(document, pieces, ["card", "one"])?.frame, "outer", "先に渡した要素の理由を出す");
});

test("理由を出した後に、並ばなくなった要素、見えないか選べない要素、消えた要素には、理由を出さない", () => {
  const reason = (ids: string[], change?: { [id: string]: Partial<Element> }) => reasonFor(...lists(change), ids)?.frame;
  assert.equal(reason([]), undefined);
  assert.equal(reason(["one"], { list: { frame: { mode: "" } } }), undefined, "自動配置を外した");
  assert.equal(reason(["one"], { list: { children: ["two"] }, card: { children: ["inside", "group", "one"] } }), undefined, "別のフレームへ移した");
  assert.equal(reason(["gone"]), undefined, "消えた");
  assert.equal(reason(["gone", "one"]), "list", "一緒に選んだ要素が消えた");
  for (const change of [{ hidden: true }, { locked: true }]) {
    assert.equal(reason(["one"], { one: change }), undefined, `要素: ${Object.keys(change)}`);
    assert.equal(reason(["one"], { list: change }), undefined, `フレーム: ${Object.keys(change)}`);
  }
});

test("揃えるか等間隔にしても動かなかった、並んだ要素を伝える。動く要素は伝えない", () => {
  const [document, pieces] = lists();
  assert.deepEqual(arrangedInVain(document, pieces, ["one", "two"]), ["one", "two"]);
  assert.deepEqual(arrangedInVain(document, pieces, ["one", "inside", "free"]), ["one"]);
  assert.deepEqual(arrangedInVain(document, pieces, ["card", "one"]), ["one", "card"], "奥の要素を先に伝える");
  assert.deepEqual(arrangedInVain(document, pieces, ["inside", "dot", "free"]), [], "並んだフレームの中の、並んでいない要素");
  assert.deepEqual(arrangedInVain(document, pieces, ["list", "one"]), ["list"], "祖先も選んでいる要素");
});

const canvas = { width: 900, height: 700 };
const label = { width: 400, height: 44 };

test("理由は、要素の上に出す。入らなければ、下、右、左の順に、キャンバスに収まって要素に重ならない所へ出す", () => {
  const at = (left: number, top: number, width: number, height: number) => labelAt({ left, top, width, height }, label, canvas);
  assert.deepEqual(at(300, 300, 200, 40), { left: 200, top: 248 }, "上");
  assert.deepEqual(at(300, 68, 200, 40), { left: 200, top: 16 }, "上にちょうど入る");
  assert.deepEqual(at(300, 67, 200, 40), { left: 200, top: 151 }, "下。大きさの数字を避ける");
  assert.deepEqual(at(100, 40, 200, 600), { left: 308, top: 318 }, "右");
  assert.deepEqual(at(100, 40, 200, 530), { left: 308, top: 283 }, "下に入れると、右下の表示の欄に重なる");
  assert.deepEqual(at(600, 40, 200, 600), { left: 192, top: 318 }, "左");
  assert.deepEqual(at(100, 40, 200, 40), { left: 16, top: 124 }, "右にも入るが、下を先にする");
  assert.deepEqual(at(100, -600, 200, 1200), { left: 308, top: 16 }, "右。要素の真ん中は、キャンバスの上の外");
  assert.deepEqual(at(0, 300, 40, 40), { left: 16, top: 248 }, "左の端");
  assert.deepEqual(at(860, 300, 40, 40), { left: 484, top: 248 }, "右の端");
});

test("離した所には、理由を出さない。どこも空いていなければ、要素に重ねて、上の端か下の端に出す", () => {
  const at = (left: number, top: number, width: number, height: number, x: number, y: number) => labelAt({ left, top, width, height }, label, canvas, { x, y });
  assert.deepEqual(at(300, 300, 200, 40, 400, 270), { left: 200, top: 384 }, "上");
  assert.deepEqual(at(300, 300, 200, 40, 590, 241), { left: 200, top: 384 }, "上の、ボタンのそば");
  assert.deepEqual(at(300, 300, 200, 40, 400, 239), { left: 200, top: 248 }, "上に出す理由より、さらに上");
  assert.deepEqual(at(300, 300, 200, 40, 194, 270), { left: 200, top: 384 }, "上の、文のすぐ横");
  assert.deepEqual(at(300, 300, 200, 40, 191, 270), { left: 200, top: 248 }, "上に出す理由の、左");
  assert.deepEqual(at(300, 300, 200, 40, 609, 270), { left: 200, top: 248 }, "上に出す理由の、右");
  assert.deepEqual(at(300, 300, 200, 40, 400, 320), { left: 200, top: 248 }, "要素の上");
  assert.deepEqual(at(100, 40, 200, 40, 200, 140), { left: 308, top: 38 }, "下。上には入らない");
  assert.deepEqual(at(430, 40, 40, 600, 600, 340), { left: 22, top: 318 }, "右。上と下には入らない");
  assert.deepEqual(at(50, 20, 800, 640, 450, 340), { left: 250, top: 16 }, "まわりに入らない");
  assert.deepEqual(at(50, 20, 800, 640, 450, 40), { left: 250, top: 600 }, "まわりに入らず、上の端で離した");
});

test("要素がキャンバスより大きいか、外にあっても、理由はキャンバスの中に収める", () => {
  for (const [name, left, top, width, height] of [
    ["全体より大きい", -500, -500, 3000, 3000],
    ["上の外", 300, -900, 200, 40],
    ["下の外", 300, 1900, 200, 40],
    ["左の外", -900, 300, 200, 40],
    ["右の外", 1900, 300, 200, 40],
  ] as const) {
    for (const size of [canvas, { width: 432, height: 300 }]) {
      const at = labelAt({ left, top, width, height }, label, size);
      assert.ok(at.left >= 16 && at.top >= 16 && at.left + label.width <= size.width - 16 && at.top + label.height <= size.height - 56, `${name} ${size.width}: ${JSON.stringify(at)}`);
    }
  }
  assert.deepEqual(labelAt({ left: -500, top: -500, width: 3000, height: 3000 }, label, canvas), { left: 484, top: 16 }, "どこにも入らなければ、上の端");
});

test("理由は、カーソルを最後に動かしてから 6 秒で消す。重ねているか、ボタンに移っている間は消さない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let held = false;
  let closed = 0;
  const { wait, stop } = fading(() => held, () => closed++);
  t.mock.timers.tick(5999);
  assert.equal(closed, 0);
  wait();
  t.mock.timers.tick(5999);
  assert.equal(closed, 0, "カーソルを動かした");
  held = true;
  t.mock.timers.tick(20000);
  assert.equal(closed, 0, "重ねている");
  held = false;
  t.mock.timers.tick(6000);
  assert.equal(closed, 1, "離れた");
  t.mock.timers.tick(20000);
  assert.equal(closed, 1);

  fading(() => false, () => closed++).stop();
  t.mock.timers.tick(20000);
  assert.equal(closed, 1, "先に消した");
  stop();
});

const linesOf = (path: string, wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, path), "utf8")
    .split("\n")
    .filter((line) => wanted.test(line) && !line.startsWith("import "))
    .map((line) => line.trim());

test("編集画面は、揃えるか等間隔にした後に理由を出し、選択か文書を変えるか、取り消すと消す。揃えるボタンは並んだ要素も数えて出し、解除のボタンは名前を出したフレームの自動配置を外す", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /[sS]tuck\b|const setSelected|const change = |const arrange = |change\(send, notMoved\(|undoTarget\(|onFree=|units=/), [
    "const { selected, chosen, stuck } = workingOn(working, page?.id);",
    "const setSelected = (next: string[] | ((now: string[]) => string[])) =>",
    'setWorking((now) => ({ ...now, selected: typeof next === "function" ? next(now.selected) : next, pen: undefined, stuck: undefined }));',
    "const setStuck = (stuck?: Stuck) => setWorking((now) => ({ ...now, stuck }));",
    "const change = (send: Send, failure = NOT_CHANGED) => {",
    "setStuck(undefined);",
    "const arrange = (arrangement: Arrangement) => {",
    "change(send, notMoved(selected)).catch(ignore);",
    "setStuck({ ids: arrangedInVain(file!.document, pieces, selected) });",
    'if (!file || undoTarget(command, document.activeElement, covered || !!refused || !!playing) !== "file") return;',
    "setStuck(undefined);",
    "stuck={stuck}",
    "onStuck={setStuck}",
    "onFree={(frame) => changeEach({ [frame]: { noLayout: true } }).catch(ignore)}",
    "units={outermost(pieces, selected).length}",
  ]);
});

test("キャンバスは、動いた要素を送った後に、動かなかった理由を、離した所と一緒に伝え、いまの文書から求めた理由を出す", () => {
  assert.deepEqual(linesOf("../canvas/Canvas.tsx", /onStuck\(|reasonFor\(|settle\(released|onSelect\(released/), [
    "const reason = stuck && reasonFor(document, shown, stuck.ids);",
    'if ("select" in released) onSelect(released.select);',
    "settle(released.rects, () => onMove(ids, dx, dy, newParents(released.rects)));",
    'if ("stuck" in released && released.stuck) onStuck({ ids: released.stuck, dropped: onCanvas(event) });',
    "{view && reason && <Unmovable stuck={stuck} reason={reason} view={view} onFree={onFree} onClose={() => onStuck(undefined)} />}",
  ]);
});

test("理由は、離した所を避けて置き、ほかの所を押すと消す。カーソルを動かすと数え直し、カーソルを重ねているか、ボタンに移っている間は残す", () => {
  assert.deepEqual(linesOf("Unmovable.tsx", /labelAt|place\b|fading|onClose\(\)|EventListener|stop\(\)|stuck\]|role=|Icon |<button|contains/), [
    "const place = () => {",
    "const at = labelAt(seen, { width: offsetWidth, height: offsetHeight }, { width: parentElement!.clientWidth, height: parentElement!.clientHeight }, stuck.dropped);",
    "place();",
    'addEventListener("resize", place);',
    'return () => removeEventListener("resize", place);',
    'const { wait, stop } = fading(() => label.current!.matches(":is(:hover, :focus-within)"), onClose);',
    "if (!label.current!.contains(target as Node)) onClose();",
    'addEventListener("pointermove", wait);',
    'addEventListener("pointerdown", press, true);',
    "stop();",
    'removeEventListener("pointermove", wait);',
    'removeEventListener("pointerdown", press, true);',
    "}, [stuck]);",
    '<p role="alert">',
    "<WarningIcon />",
    '<button type="button" className="button" onClick={() => onFree(frame)}>',
  ]);
});

test("理由は、裏をぼかして透かし、縁に明るい線を付け、どの色の上でも、文字と背景の明るさの比を 4.5 以上にする。「透明度を下げる」では透かさない", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "../..", path), "utf8");
  const css = read("app.css");
  const [, rule] = css.match(/^\.unmovable \{([^}]*)\}/m)!;
  for (const property of ["backdrop-filter", "-webkit-backdrop-filter"]) assert.match(rule!, new RegExp(`^  ${property}: blur\\(`, "m"));
  assert.match(rule!, /^  box-shadow: inset 0 0 0 1px rgba\(255, 255, 255, /m);

  const [red, green, blue, alpha] = rule!.match(/^  background: rgba\((.+)\);/m)![1]!.split(", ").map(Number) as [number, number, number, number];
  assert.ok(alpha < 1);
  const ink = read("theme.css").match(/--ink: #(..)(..)(..);/)!.slice(1).map((part) => parseInt(part, 16));
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const behind of [[0, 0, 0], [255, 255, 255], [128, 128, 128], [15, 28, 38], [30, 58, 138], [190, 18, 60]]) {
    const seen = [red, green, blue].map((part, i) => part * alpha + behind[i]! * (1 - alpha));
    const ratio = (luminance(seen) + 0.05) / (luminance(ink) + 0.05);
    assert.ok(ratio >= 4.5, `${behind}: ${ratio}`);
  }

  assert.match(css, /@media \(prefers-reduced-transparency: reduce\) \{\n  \.unmovable \{\n    background: var\(--surface\);\n/);
});

test("理由の注意のアイコンは、折り返しても文の左に置き、読み上げでは読まない", () => {
  assert.equal(linesOf("../../files/icons.tsx", /<svg.* aria-hidden="true"/).length, 1);
  const css = readFileSync(join(import.meta.dirname, "../../app.css"), "utf8");
  assert.match(css, /^\.unmovable p \{\n  position: relative;\n[^}]*  padding-left: 26px;/m);
  assert.match(css, /^\.unmovable p svg \{\n  position: absolute;\n[^}]*  left: 0;/m);
});
