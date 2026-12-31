import assert from "node:assert/strict";
import { test } from "node:test";
import { laidOut } from "../../render/layout.ts";
import { corner, element, everyKind, file, layout, rectangle } from "../tools/sample.ts";
import { type Chosen, chosenOf, piecesOf } from "../tools/selection.ts";
import type { Face } from "./faces.ts";
import { addPart, combinableOf, familyAll, fillAll, flowTo, layoutItemsOf, layOut, lengthAll, nameOf, paintsOf, pictureOf, removePart, sectionsOf, strokeAll, valueOf, widenAll } from "./sections.ts";

const choose = (...ids: string[]) => {
  const document = everyKind();
  document.elements!.screen!.name = "一覧";
  document.elements!.screen!.frame!.fill = { direct: { r: 1, g: 2, b: 3, a: 4 } };
  const page = document.pages![0]!;
  return chosenOf(document, page, piecesOf(document, page), ids);
};
const names = (chosen: Chosen[]) => sectionsOf(chosen).map(({ title, items, part, open, removable }) =>
  [title, ...items, ...(part ? [open ? (removable ? "−" : "") : "＋"] : [])].filter(Boolean).join(" "),
);
const shown = (...ids: string[]) => names(choose(...ids));

const PLACE = "位置とサイズ x y width height";
const color = (r: number) => ({ r, g: 0, b: 0, a: 255 });
const ink = { color: { direct: { r: 29, g: 36, b: 51, a: 255 } }, width: 1 };

test("1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す", () => {
  assert.deepEqual(shown("screen"), ["位置 x y", "画面の大きさ width height", "背景", "ライトとダーク", "自動配置 ＋"]);
  assert.deepEqual(shown("shape"), [`${PLACE} cornerRadius opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("circle"), [`${PLACE} opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("falling"), [`${PLACE} opacity`, "線"]);
  assert.deepEqual(shown("star"), [`${PLACE} sides opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("drop"), [`${PLACE} opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("ring"), [`${PLACE} opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("straight"), [`${PLACE} opacity`, "塗り ＋", "線 −"]);
  assert.deepEqual(shown("label"), ["色", "位置 x y"]);
  assert.deepEqual(shown("photo"), [PLACE]);
  assert.deepEqual(shown("button"), ["位置 x y"]);
  assert.deepEqual(shown("group"), [PLACE]);
});

test("自動配置のフレームでは設定を開き、中に並ぶ要素では、位置を出さない", () => {
  const document = everyKind();
  const { screen, group } = document.elements!;
  screen!.frame!.layout = layout("vertical", [1, 2, 3, 4], 5);
  screen!.children = [...screen!.children!, "card"];
  document.elements!.card = element(0, 0, 10, 10, { frame: { mode: "", layout: layout("horizontal", [0, 0, 0, 0], 0) }, children: ["inner"] });
  document.elements!.inner = element(0, 0, 5, 5, { frame: { mode: "" } });
  document.elements!.free = element(0, 0, 5, 5, { frame: { mode: "" } });
  document.elements!.bare = element(0, 0, 5, 5, rectangle());
  group!.children = [...group!.children!, "free", "bare"];
  const page = document.pages![0]!;
  const laid = laidOut(document);
  const of = (...ids: string[]) => names(chosenOf(laid, page, piecesOf(laid, page), ids));
  assert.deepEqual(of("screen"), ["位置 x y", "画面の大きさ width height", "背景", "ライトとダーク", "自動配置 −"]);
  assert.deepEqual(of("card"), ["サイズ width height", "自動配置 −", "塗り", "ライトとダーク"]);
  assert.deepEqual(of("inner"), ["サイズ width height", "自動配置 ＋", "塗り", "ライトとダーク"]);
  assert.deepEqual(of("free"), [PLACE, "自動配置 ＋", "塗り", "ライトとダーク"], "自動配置の中のグループの中");
  assert.deepEqual(of("card", "free"), ["サイズ width height", "自動配置 −", "塗り", "ライトとダーク"]);
  assert.deepEqual(of("shape"), ["サイズ width height cornerRadius opacity", "塗り −", "線 ＋"]);
  assert.deepEqual(of("bare", "card"), ["サイズ width height", "塗り"]);
  assert.deepEqual([of("group"), of("button"), of("photo")], [["サイズ width height"], [], ["サイズ width height"]]);
  const [chosen] = chosenOf(laid, page, piecesOf(laid, page), ["screen"]);
  assert.deepEqual(chosen!.spacing, { direction: "vertical", wrap: false, columns: 0, top: 1, right: 2, bottom: 3, left: 4, gap: 5, rowGap: 0 });
  screen!.frame!.layout = layout("vertical", [0, 0, 0, 0], 0);
  screen!.children = ["label"];
  const written = laidOut(document);
  assert.deepEqual(names(chosenOf(written, page, piecesOf(written, page), ["label"])), ["色"]);
});

test("自動配置は、縦、間隔 16、余白 0 で付ける。変えた設定は、自動配置のフレームだけに入れる", () => {
  const chosen = choose("screen", "front");
  const added = layout("vertical", [0, 0, 0, 0], 16);
  assert.deepEqual(addPart(chosen, "layout"), { screen: { addLayout: added }, front: { addLayout: added } });
  assert.deepEqual(removePart(chosen, "layout"), { screen: { noLayout: true }, front: { noLayout: true } });
  const [screen, front] = chosen;
  const spacing = { direction: "vertical", wrap: false, columns: 0, top: 0, right: 0, bottom: 0, left: 0, gap: 16, rowGap: 0 };
  assert.deepEqual(layOut([{ ...screen!, spacing }, front!], { wrap: true, gap: { direct: 3 } }), { screen: { wrap: true, gap: { direct: 3 } } });
  assert.deepEqual(flowTo([{ ...screen!, spacing }, front!], "horizontal"), { screen: { direction: "horizontal" } });
});

test("初めてグリッドにすると、2 列で、行間を間隔と同じにする。列数があれば、前の列数と行間のままにする", () => {
  const [screen, front] = choose("screen", "front");
  const spacing = { direction: "vertical", wrap: true, columns: 0, top: 0, right: 0, bottom: 0, left: 0, gap: 7, rowGap: 0 };
  const frame = { mode: "", layout: layout("vertical", [0, 0, 0, 0], 7) };
  const both = [{ ...screen!, frame, spacing }, { ...front!, spacing: { ...spacing, direction: "horizontal", columns: 3, rowGap: 9 } }];
  assert.deepEqual(flowTo(both, "grid"), { screen: { direction: "grid", columns: 2, rowGap: { direct: 7 } }, front: { direction: "grid" } });
  assert.deepEqual(flowTo([{ ...screen!, spacing: { ...spacing, direction: "grid", columns: 3 } }], "vertical"), { screen: { direction: "vertical" } }, "縦へ戻す");
});

test("初めてグリッドにするとき、間隔に変数を割り当てていれば、行間も同じ変数にする", () => {
  const document = file({ screen: element(0, 0, 99, 99, { frame: { mode: "", layout: { ...layout("vertical", [0, 0, 0, 0], 0), gap: { variable: "v" } } } }) }, ["screen"], { numbers: { v: { name: "", light: 7, dark: 9 } } });
  const laid = laidOut(document);
  const chosen = chosenOf(laid, laid.pages![0], piecesOf(laid, laid.pages![0]), ["screen"]);
  assert.deepEqual(flowTo(chosen, "grid"), { screen: { direction: "grid", columns: 2, rowGap: { variable: "v" } } });
});

test("グリッドでは列数、列間、行間を、縦と横では間隔と折り返しを出し、一緒に選ぶとどちらも出さない", () => {
  const [screen, front] = choose("screen", "front");
  const of = (...directions: string[]) =>
    layoutItemsOf(directions.map((direction, at) => ({ ...[screen!, front!][at]!, spacing: { direction, wrap: false, columns: 2, top: 0, right: 0, bottom: 0, left: 0, gap: 0, rowGap: 0 } })));
  const grid = ["columns", "columnGap", "rowGap"];
  const line = ["gap", "wrap"];
  assert.deepEqual([of("grid"), of("vertical"), of("horizontal"), of("grid", "grid"), of("vertical", "horizontal")], [grid, line, line, grid, line]);
  assert.deepEqual([of("grid", "vertical"), of("horizontal", "grid")], [[], []]);
});

test("複数を選ぶと、すべてに当てはまる設定だけを出す", () => {
  assert.deepEqual(shown("shape", "front"), [`${PLACE} cornerRadius opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("shape", "circle", "star", "drop"), [`${PLACE} opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("shape", "rising"), [`${PLACE} opacity`, "線"]);
  assert.deepEqual(shown("star", "photo"), [PLACE]);
  assert.deepEqual(shown("screen", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("shape", "photo"), [PLACE]);
  assert.deepEqual(shown("shape", "label"), [PLACE]);
  assert.deepEqual(shown("shape", "button"), ["位置 x y"]);
  assert.deepEqual(shown("label", "label"), ["色", "位置 x y"]);
});

test("グループの位置と大きさは、枠の左上と大きさを、親の座標で出す。値を入れると、選んだすべてを、その値にする", () => {
  const [group, shape] = choose("group", "shape");
  assert.deepEqual([group!.x, group!.y, group!.width, group!.height], [110, 10, 60, 20]);
  assert.deepEqual([shape!.x, shape!.width], [10, 50]);
  assert.deepEqual(lengthAll([group!, shape!], "width", 20), { group: { width: 20 }, shape: { width: 20 } });
  assert.deepEqual(lengthAll([shape!], "cornerRadius", 8), { shape: { cornerRadius: { direct: 8 } } });
});

test("塗りと線は、付けるまで閉じておき、付けると開く", () => {
  const document = everyKind();
  document.elements!.shape!.rectangle!.fill = undefined;
  document.elements!.circle!.ellipse!.stroke = ink;
  const page = document.pages![0]!;
  const open = (...ids: string[]) => sectionsOf(chosenOf(document, page, piecesOf(document, page), ids)).flatMap(({ part, open }) => (part ? [open] : []));
  assert.deepEqual([open("shape"), open("circle"), open("shape", "circle")], [[false, false], [true, true], [true, true]]);
});

test("ペンで点を編集している間は、塗りと線だけを出す", () => {
  assert.deepEqual(paintsOf(choose("drop")).map(({ title }) => title), ["塗り", "線"]);
});

test("欄には、要素の値を出す", () => {
  const [shape, star, line] = choose("shape", "star", "rising");
  assert.deepEqual([valueOf(shape!, "cornerRadius"), valueOf(star!, "sides"), valueOf(line!, "opacity"), valueOf(shape!, "x")], [0, 5, 100, 10]);
});

test("線の色と太さは、線のない図形にも、見える線を付けて入れる", () => {
  const chosen = choose("shape", "star");
  chosen[1]!.stroke!.color.a = 9;
  assert.deepEqual(strokeAll(chosen, "#070000"), {
    shape: { addStroke: ink, strokeColor: { direct: color(7) } },
    star: { addStroke: ink, strokeColor: { direct: { ...color(7), a: 9 } } },
  });
  assert.deepEqual(widenAll(chosen, 6), { shape: { addStroke: ink, strokeWidth: 6 }, star: { addStroke: ink, strokeWidth: 6 } });
});

test("「＋」は見える塗りと線を付け、「−」は選んだすべてから外す", () => {
  const chosen = choose("shape", "star");
  assert.deepEqual(addPart(chosen, "fill").star, { fill: { direct: { r: 217, g: 217, b: 217, a: 255 } } });
  assert.deepEqual(addPart(chosen, "stroke"), { shape: { addStroke: ink }, star: { addStroke: ink } });
  assert.deepEqual([removePart(chosen, "fill"), removePart(chosen, "stroke")], [
    { shape: { noFill: true }, star: { noFill: true } },
    { shape: { noStroke: true }, star: { noStroke: true } },
  ]);
});

test("名前は、1 個を選んだときだけ出す", () => {
  assert.equal(nameOf(choose("screen")), "一覧");
  assert.equal(nameOf(choose("screen", "front")), undefined);
});

test("画像の名前と元の大きさは、画像を 1 個だけ選んだときに出す", () => {
  assert.deepEqual(pictureOf(choose("photo")), { asset: "photo", type: "png", file: "写真.png", width: 100, height: 100 });
  assert.equal(pictureOf(choose("shape")), undefined);
  assert.equal(pictureOf(choose("photo", "shape")), undefined);
});

test("まとめて色を変えても、それぞれの透明度を残す", () => {
  assert.deepEqual(fillAll(choose("screen", "front"), "#0a6c96"), {
    screen: { fill: { direct: { r: 10, g: 108, b: 150, a: 4 } } },
    front: { fill: { direct: { r: 10, g: 108, b: 150, a: 255 } } },
  });
});

test("まとめて書体を変えても、それぞれの太さを残す", () => {
  const face = (name: string, family: string, weight: number): Face => ({ name, family, style: "", weight, italic: false });
  const faces = [face("Arial-Bold", "Arial", 0.4), face("Arial", "Arial", 0), face("Helvetica", "Helvetica", 0), face("Helvetica-Bold", "Helvetica", 0.4)];
  const [label] = choose("label");
  const chosen = ["Arial-Bold", "Arial", "Gone"].map((font) => ({ ...label!, id: font, letters: { ...label!.letters!, font } }));
  assert.deepEqual(familyAll(chosen, faces, "Helvetica"), { "Arial-Bold": { font: "Helvetica-Bold" }, Arial: { font: "Helvetica" }, Gone: { font: "Helvetica" } });
  assert.deepEqual(familyAll(chosen.slice(0, 1), [], "HiraginoSans-W6"), { "Arial-Bold": { font: "HiraginoSans-W6" } }, "一覧が届く前");
});

test("閉じた図形 2 つを選ぶと「形を合わせる」を出し、合わせた形 1 つでは「元の2つに戻す」を出す。開いた線か、中に要素が入った図形を含めば、理由を出して押せなくする", () => {
  const closed = ["shape", "circle", "star", "drop", "ring"];
  for (const one of closed) for (const other of closed) if (one !== other) assert.deepEqual(combinableOf(choose(one, other)), {}, `${one} と ${other}`);
  assert.deepEqual(combinableOf(choose("ring")), { separates: "ring" });
  const open = { refused: "閉じた図形を2つ選ぶと、合わせられます。" };
  for (const line of ["falling", "rising", "straight", "curved"]) assert.deepEqual([combinableOf(choose("shape", line)), combinableOf(choose(line, "ring"))], [open, open], line);
  const [shape, circle] = choose("shape", "circle");
  assert.deepEqual(combinableOf([shape!, { ...circle!, children: ["label"] }]), { refused: "中に要素が入った図形は、合わせられません。" });
  for (const other of ["label", "photo", "screen", "group", "button"]) assert.equal(combinableOf(choose("shape", other)), undefined, other);
  assert.deepEqual([combinableOf([]), combinableOf([shape!]), combinableOf(choose("shape", "circle", "star"))], [undefined, undefined, undefined]);
});
