import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { laidOut, laidRects } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import type { Element } from "../../render/document.ts";
import type { Node } from "../../render/scene.ts";
import { actionsOf, ancestorsOf, clickedRow, detachable, dragOn, dropAt, editable, endsDrag, forgetArrived, heightIn, heldRow, layersOf, lineIn, marked, menuRow, menuTargets, opening, picked, pulled, originalAround, regrouped, type RowPress, rowsOf, sameRows, shiftsInto, targetsIn, ungrouped } from "../panels/layers.ts";
import { type Arrangement, distancesOf, labelOf, shifted, snap, stopsOf } from "./alignment.ts";
import { dragHandlers } from "./drag.ts";
import { drawnFrame, fallbacks, framesOf, isEmpty, nextName, numbered, pageOf, placedOn, pressOn, toolOf, withTool, workingOn } from "./frames.ts";
import { areaOf, arranged, cornerShown, cursorTo, draggedRects, dragInView, dragTo, fixed, handleAt, holdersOf, isOutOfView, landingOf, layered, newParents, panelDocument, positioned, type Press, pressAt, pressedAgain, release, reshaped, snapped, stopsAt, withRects } from "./gestures.ts";
import { linksOf, nameAt, routeOf, stubOf } from "./links.ts";
import { calledIn, holdsComponent, isInOriginal, joined, originalsIn } from "./originals.ts";
import { beyond, canClose, closing, commanded, distance, edited, isStarting, leaving, newPath, type PathEdit, penPressAt, pointKept, pointOf, pressedWith, pulledTo, rectsOf, savePath, smoothed, startOrder, stepOf, stepped, targetOf } from "./pen.ts";
import { begun, simplified, strokeOf, throughAll, traced, whileDrawing } from "./pencil.ts";
import { cents, notTaken, sized, spotAt, spotOfTool } from "./pictures.ts";
import { drop, element, everyKind, file, kinds, layout, picture, rectangle, stroke } from "./sample.ts";
import { asDrawn, boxesOf, boxOf, chosenOf, contains, drawnIn, elementAt, enclosed, encloses, flows, frameAt, groupAround, holderAt, holdersAt, holds, isAt, isCovered, isInSight, isScreen, laidIn, meets, modeIn, movable, movedBy, outermost, outlinesOf, overlap, painted, paintedAbove, paints, pathAt, piecesAt, piecesOf, pull, ratioOf, showsIn, sizeOf, targetsOf, toggled, uncovered, unitsIn } from "./selection.ts";
import { type Drawn, drawnElement, droppedInstance, nameOfNew, newFrame, saveDrawn, shapeShown, withDrawn, withoutPlaced, withPlaced } from "./shapes.ts";
import { applied, fitted, rewrite, rewritePressed, touchesText, withText, withWriting, writeAt } from "./texts.ts";
import { arrangedInVain, draggedInVain, fading, labelAt, reasonFor } from "./unmovable.ts";

const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(await CanvasKitInit(), new Uint8Array(font).buffer, async () => undefined);

const READERS = [
  "includes", "indexOf", "lastIndexOf", "find", "findIndex", "findLast", "findLastIndex", "some", "every",
  "filter", "map", "flatMap", "forEach", "reduce", "reduceRight", "sort", "toSorted", Symbol.iterator,
];

function readsIn(run: () => unknown): number {
  let reads = 0;
  const original = Object.fromEntries(READERS.map((name) => [name, (Array.prototype as any)[name]]));
  const counting = READERS.map((name) => [
    name,
    function (this: unknown[], ...given: unknown[]) {
      reads += this.length;
      return original[name as string].apply(this, given);
    },
  ]);
  Object.assign(Array.prototype, Object.fromEntries(counting));
  try {
    run();
  } finally {
    Object.assign(Array.prototype, original);
  }
  return reads;
}

function everythingSelected(screens: number) {
  const numbers = Array.from({ length: screens }, (_, number) => number);
  const looks = [...Object.values(kinds), { line: { stroke, opacity: 100, rising: false } }, { text: everyKind().elements!.label!.text }];
  const elements = numbers.flatMap((number) => [
    [`screen${number}`, element(number * 200, 0, 100, 100, { frame: { mode: "" }, children: [`shape${number}`, `photo${number}`] })],
    [`shape${number}`, element(30, 30, 40, 40, looks[number % looks.length])],
    [`photo${number}`, element(80, 80, 20, 20, { image: picture(20, 20) })],
    [`item${number}`, element(number, 0, 1, 1, rectangle())],
    [`part${number}`, element(number, 0, 1, 1, rectangle())],
    [`tile${number}`, element(number, 0, 1, 1, { image: picture(1, 1) })],
    [`use${number}`, element(number, 0, 0, 0, { instance: { component: "badge", choice: null, texts: null } })],
  ]);
  const curve = element(0, 400, 30, 40, { path: { opacity: 100, ...drop } });
  const list = element(0, 200, screens, 100, { frame: { mode: "" }, children: numbers.map((number) => `item${number}`) });
  const group = element(0, 400, 0, 0, { group: {}, children: numbers.flatMap((number) => [`part${number}`, `tile${number}`, `use${number}`]) });
  const original = { root: element(0, 0, 0, 0, { group: {}, children: ["mark"] }), mark: element(0, 0, 1, 1, rectangle()) };
  const document = file({ ...Object.fromEntries(elements), list, group, curve, ...original }, ["curve", "list", "group", ...numbers.map((number) => `screen${number}`)], { components: { badge: [{ choice: null, root: "root" }] } });
  const page = document.pages![0]!;
  const pieces = piecesOf(document, page);
  const selected = [...Object.keys(document.elements!), ...numbers.map((number) => `gone${number}`)];
  const at = { x: (screens - 1) * 200 + 50, y: 50 };
  const drag = { from: { x: -1, y: -1 }, to: { x: screens * 100, y: 200 }, moved: true };
  const presses: Press[] = [
    { ...drag, kind: "place", tool: "rectangle" },
    { ...drag, kind: "area", kept: selected },
    { ...drag, kind: "move", ids: selected, grabbed: "list", clicked: selected },
    { from: { x: 0, y: 200 }, to: { x: 50, y: 50 }, moved: true, kind: "move", ids: numbers.map((number) => `item${number}`), grabbed: "item0", clicked: [] },
    { ...drag, kind: "resize", id: "list", corner: "se" },
    { ...drag, kind: "resize", id: "group", corner: "se" },
  ];
  const rects = Object.fromEntries(selected.map((id) => [id, { x: 1, y: 1, into: "" }]));
  const outlines = outlinesOf(document, pieces, selected, true);
  const drawns: Drawn[] = [newFrame(outlines[0]!), { ...newFrame(outlines[0]!), parent: "list" }];
  const widths = Object.fromEntries(selected.map((id) => [id, { width: 50 }]));
  const written = { ...writeAt(document, page, pieces, { x: 0, y: 200 }), text: "注文" };
  const stops = stopsOf(pieces, ["screen0"], [""])!;
  const layers = layersOf(document, page);
  const opened = new Set(layers.keys());
  const flowing = laidOut({ ...document, elements: { ...document.elements, list: { ...list, frame: { mode: "", layout: layout("horizontal", [0, 0, 0, 0], 0) } } } });
  const flowingPieces = piecesOf(flowing, page);
  const rows = rowsOf(layers, opened);
  const row: RowPress = { id: "list", ids: selected, from: 0, at: rows.length, moved: true, rows };
  return { flowing, flowingPieces, document, page, pieces, selected, at, presses, rects, outlines, drawns, widths, written, stops, layers, opened, rows, row, target: targetOf(document, pieces, ["curve"], {})! };
}

const ARRANGEMENTS: Arrangement[] = [{ axis: "x", to: "end" }, { axis: "x", to: "even" }];
const EDIT: PathEdit = { at: "last", move: { x: 1 } };
const TRAIL = [{ x: 0, y: 0 }, { x: 20, y: 30 }, { x: 60, y: 0 }];
const STROKE = { points: TRAIL, cursor: TRAIL[2]!, page: "page", pen: { drawing: { id: "new", start: { ...TRAIL[0]!, smooth: false } } } };

type Sample = ReturnType<typeof everythingSelected>;

const calls: { [name: string]: (sample: Sample) => unknown } = {
  originalsIn: ({ document }) => originalsIn(document),
  calledIn: ({ document }) => calledIn(document),
  joined: ({ document }) => Object.values(document.components!).flatMap((variants) => variants!.map(({ choice }) => joined(choice))),
  holdsComponent: ({ document }) => Object.keys(document.elements!).map((id) => holdsComponent(document, originalsIn(document), id)),
  isInOriginal: ({ document, pieces }) => pieces.map(({ within }) => isInOriginal(originalsIn(document), within)),
  originalAround: ({ layers, selected }) => selected.map((id) => originalAround(layers, id)),
  piecesOf: ({ document, page }) => piecesOf(document, page),
  contains: ({ pieces, at }) => pieces.map(({ seen }) => contains(seen, at)),
  showsIn: ({ pieces }) => pieces.map(({ node, seen }) => showsIn(seen, node)),
  paints: ({ pieces }) => pieces.map(paints),
  isAt: ({ pieces, at }) => pieces.map((piece) => isAt(piece, at)),
  piecesAt: ({ pieces, at }) => piecesAt(pieces, at, 1),
  elementAt: ({ pieces, at }) => elementAt(pieces, at, 1),
  pathAt: ({ document, pieces }) => pathAt(document, pieces, { x: 15, y: 420 }, 1, "curve"),
  groupAround: ({ pieces, selected }) => groupAround(pieces, { x: 0, y: 400 }, selected, 1),
  unitsIn: ({ pieces, selected }) => pieces.map(unitsIn(pieces, selected, true)),
  holds: ({ document }) => Object.values(document.elements!).map((element) => holds(element!)),
  holdersAt: ({ pieces, at }) => holdersAt(pieces, at),
  holderAt: ({ pieces, at }) => holderAt(pieces, at, () => ({ ...pieces.find(({ node }) => node.type === "rectangle")!.node, ...at }) as Node),
  isCovered: ({ pieces, at }) => pieces.map((piece) => isCovered(piece, at)),
  isScreen: ({ document, pieces }) => pieces.map(({ node, within }) => isScreen(document.elements![node.id]!, within)),
  isInSight: ({ pieces }) => pieces.map(isInSight),
  painted: ({ pieces }) => pieces.map(({ node }) => painted(node)),
  paintedAbove: ({ pieces }) => paintedAbove(pieces, pieces[0]!),
  meets: ({ pieces }) => pieces.map((piece) => piece.node.type !== "group" && meets(piece, piece.node)),
  drawnIn: ({ pieces }) => drawnIn(pieces, true),
  pull: ({ outlines }) => outlines.map(({ x, width }) => pull(x, width, 0, 1)),
  modeIn: ({ document, page, pieces }) => pieces.map(({ within }) => modeIn(document, page, within)),
  movedBy: ({ pieces }) => pieces.map(({ node }) => node.type !== "group" && movedBy(node, { dx: 1, dy: 1 })),
  overlap: ({ outlines }) => outlines.map((rect) => overlap(rect, rect)),
  encloses: ({ outlines }) => outlines.map((rect) => encloses(rect, rect)),
  sizeOf: ({ outlines }) => outlines.map(sizeOf),
  boxesOf: ({ pieces }) => boxesOf(pieces),
  boxOf: ({ document, pieces }) => pieces.map(({ node }) => boxOf(document, node.id, node)),
  ratioOf: ({ document, pieces }) => pieces.map(({ node }) => ratioOf(document, node)),
  toggled: ({ selected }) => toggled(selected, selected.at(-1)!),
  enclosed: ({ pieces, selected, presses }) => enclosed(pieces, areaOf(presses[1]!), unitsIn(pieces, selected)),
  outermost: ({ pieces, selected }) => outermost(pieces, selected),
  outlinesOf: ({ document, pieces, selected }) => outlinesOf(document, pieces, selected, true),
  linksOf: ({ document, page, outlines }) => {
    const elements = Object.entries(document.elements!).map(([id, element], at) => [id, { ...element!, click: { frame: at % 2 ? "away" : "list", effect: "fade", seconds: 0 } }]);
    const pages = [page, { id: "other", name: "", mode: "", children: ["away"] }];
    return linksOf({ ...document, elements: { ...Object.fromEntries(elements), away: element(0, 0, 1, 1, { frame: { mode: "" } }) }, pages }, page, outlines);
  },
  routeOf: ({ outlines }) => outlines.map((from) => routeOf(from, outlines[0]!)),
  stubOf: ({ outlines }) => outlines.map(stubOf),
  nameAt: ({ outlines }) => outlines.map((from) => nameAt(stubOf(from), from, from)),
  uncovered: ({ document, selected }) => uncovered(document, selected[0]!),
  chosenOf: ({ document, page, pieces, selected }) => chosenOf(document, page, pieces, selected),
  asDrawn: ({ document, page, pieces, selected }) => {
    const chosen = chosenOf(document, page, pieces, selected);
    return asDrawn(chosen, chosen);
  },
  targetsOf: ({ document, pieces, selected }) => targetsOf(document, pieces, selected),
  stopsAt: ({ flowing, flowingPieces, presses }) => presses.map((press) => press.kind === "move" && stopsAt(press, landingOf(press, flowing, flowingPieces)!, flowing, flowingPieces)),
  stopsOf: ({ pieces, presses }) => presses.map((press) => press.kind === "move" && stopsOf(pieces, outermost(pieces, press.ids), ["", "list"])),
  snap: ({ stops }) => snap(stops, 0, 0, 1),
  snapped: ({ presses, stops, document }) => presses.map((press) => snapped(press, stops, 1, document)),
  shifted: ({ pieces }) => pieces.map(({ node }) => shifted(node.x, 1)),
  labelOf: ({ outlines, stops }) => labelOf(outlines[0]!, snap(stops, 0, 0, 1).guides),
  distancesOf: ({ pieces, selected }) => ARRANGEMENTS.map((arrangement) => distancesOf(pieces, outermost(pieces, selected), arrangement)),
  arranged: ({ flowing, flowingPieces, document, pieces, selected, presses }) =>
    ARRANGEMENTS.map((arrangement) => [
      arranged(flowing, flowingPieces, selected, arrangement),
      arranged(document, pieces, presses.flatMap((press) => (press.kind === "move" && press.grabbed === "item0" ? press.ids : [])), arrangement),
    ]),
  positioned: ({ document, page, rects }) => positioned(document, page.id, rects),
  laidIn: ({ flowing }) => laidIn(flowing),
  flows: ({ flowing }) => Object.values(flowing.elements!).map(flows),
  movable: ({ flowing, flowingPieces, selected }) => movable(flowing, flowingPieces, selected),
  laidOut: ({ flowing }) => laidOut(flowing, engine),
  laidRects: ({ flowing }) => laidRects(flowing, laidOut(flowing, engine)),
  handleAt: ({ pieces, outlines, at }) => handleAt(pieces, outlines, at, 1),
  cornerShown: () => cornerShown("select", undefined, "se"),
  pressAt: ({ pieces, selected, at }) => pressAt("select", at, pieces, selected, true, undefined, 1),
  pressedAgain: ({ pieces, presses }) => presses.map((press) => pressedAgain(press, pieces, { detail: 2, shiftKey: false }, 1)),
  reshaped: ({ document, pieces }) => reshaped(document, pieces, { group: { x: 1, width: 1000 }, list: { x: 1 } }),
  dragTo: ({ presses, at }) => presses.map((press) => dragTo(press, at, 1)),
  cursorTo: ({ presses, at }) => presses.map((press) => cursorTo({ press, cursor: at }, at)),
  dragInView: ({ presses, at }) => presses.map((press) => dragInView({ press, cursor: at }, { x: 0, y: 0, zoom: 1 })),
  draggedRects: ({ document, pieces, presses }) => presses.map((press) => draggedRects(press, document, pieces)),
  fixed: ({ document, selected }) => fixed(document.elements![selected[0]!]!, { width: 1 }),
  holdersOf: ({ pieces, presses }) => presses.map((press) => holdersOf(press, pieces)),
  landingOf: ({ flowing, flowingPieces, presses }) => presses.map((press) => landingOf(press, flowing, flowingPieces)),
  areaOf: ({ presses }) => presses.map(areaOf),
  release: ({ flowing, flowingPieces, presses }) => presses.map((press) => release(press, 1, flowing, flowingPieces)),
  layered: ({ rects }) => layered(rects, rects),
  isOutOfView: ({ outlines }) => isOutOfView(outlines, { x: -1e6, y: 0, zoom: 1 }, { clientWidth: 1, clientHeight: 1 }),
  panelDocument: ({ document, presses }) => presses.map((press) => panelDocument(press, document, document)),
  newParents: ({ rects }) => newParents(rects),
  withRects: ({ document, rects }) => withRects(document, rects),
  drawnFrame: ({ presses }) => drawnFrame(presses[0]!, 1),
  drawnElement: ({ pieces, presses }) => presses.map((press) => press.kind === "place" && drawnElement(press, 1, pieces)),
  droppedInstance: ({ document, page, pieces, at }) => droppedInstance(document, page, "badge", at, pieces),
  newFrame: ({ outlines }) => outlines.map(newFrame),
  nameOfNew: ({ document, page, drawns }) => drawns.map((drawn) => nameOfNew(document, page, drawn)),
  withDrawn: ({ document, page, drawns }) => drawns.map((drawn) => withDrawn(document, page, { ...drawn, id: "new" })),
  withPlaced: ({ document, page, drawns }) => withPlaced(document, drawns.map((drawn, i) => ({ page: page.id, drawn: { ...drawn, id: `new${i}` } }))),
  withoutPlaced: ({ page, drawns }) => withoutPlaced(drawns.map((drawn) => ({ page: page.id, drawn: { ...drawn, id: "new" } })), { page: page.id, drawn: { ...drawns[0]!, id: "other" } }),
  saveDrawn: ({ document, page, drawns }) => saveDrawn(page, { ...drawns[0]!, id: "new" }, async () => 1)({ document, revision: 1 }),
  frameAt: ({ pieces, at }) => frameAt(pieces, at),
  writeAt: ({ document, page, pieces, at }) => writeAt(document, page, pieces, at),
  rewrite: ({ document, page, pieces }) => rewrite(document, page, pieces.findLast(({ node }) => node.type === "text")!.node),
  rewritePressed: ({ document, page, pieces }) => {
    const { node } = pieces.findLast(({ node }) => node.type === "text")!;
    return rewritePressed(document, page, pieces, { x: node.x + 1, y: node.y + 1 }, 1, node.id);
  },
  touchesText: ({ document, widths }) => touchesText(document, widths),
  fitted: ({ document, widths }) => fitted(engine, document, widths),
  applied: ({ document }) => Object.values(document.elements!).map((element) => applied(element!, { x: 1 })),
  withText: ({ document, written }) => withText(document, written),
  withWriting: ({ document, written }) => withWriting(engine, document, written),
  spotAt: ({ page, pieces, at }) => spotAt(page, pieces, at),
  spotOfTool: ({ document, page, pieces, selected, at }) => spotOfTool(document, page, pieces, selected, at),
  notTaken: ({ selected }) => notTaken(selected.map((file) => ({ file, reason: "type" }))),
  sized: ({ document }) => Object.values(document.elements!).map((element) => sized(element!.image, "width", 1)),
  cents: ({ pieces }) => pieces.map(({ node }) => cents(node.x)),
  shapeShown: () => shapeShown("line"),
  isEmpty: ({ page }) => isEmpty(page),
  framesOf: ({ document, page }) => framesOf(document, page),
  toolOf: ({ page }) => toolOf(undefined, page),
  fallbacks: ({ selected }) => fallbacks()(selected, selected)(selected),
  nextName: ({ document, page }) => nextName(document, page),
  targetOf: ({ document, pieces, selected }) => [selected, ["curve"]].map((ids) => targetOf(document, pieces, ids, {})),
  penPressAt: ({ pieces, at, target }) => [undefined, target].map((target) => penPressAt(target, pieces, at, 1, "new")),
  stepOf: ({ pieces, at, target }) => stepOf(target, {}, penPressAt(target, pieces, at, 1, "new"), 1),
  stepped: ({ document, page, target }) => stepped(document, page, target, { edit: EDIT }),
  edited: ({ target }) => edited(target.shape, EDIT),
  rectsOf: ({ target }) => rectsOf(target, EDIT),
  closing: ({ target }) => closing(target, {}, false),
  pointKept: ({ document, selected }) => pointKept(document, selected, { point: { index: 0, of: 1 } }),
  pointOf: ({ target }) => pointOf(target),
  canClose: ({ target }) => canClose(target.shape),
  isStarting: ({ target }) => isStarting(target),
  commanded: ({ target }) => commanded("delete", { ...target, point: 0 }, {}),
  pressedWith: ({ page, pieces, at, target }) => pressedWith({ press: penPressAt(target, pieces, at, 1, "new"), cursor: at, page: page.id }, {}, page.id),
  pulledTo: ({ page, pieces, at, target }) => pulledTo({ press: penPressAt(target, pieces, at, 1, "new"), cursor: at, page: page.id }, at),
  startOrder: () => startOrder(),
  dragHandlers: () => dragHandlers({ start() {}, move() {}, finish() {}, cancel() {} }),
  leaving: ({ target }) => leaving(target),
  distance: () => distance(TRAIL[0]!, TRAIL[1]!),
  beyond: () => beyond(TRAIL[0]!, TRAIL[1]!, 1),
  smoothed: ({ target }) => smoothed(target.shape, 0),
  newPath: ({ target }) => newPath(STROKE.pen.drawing, target.shape),
  begun: ({ pieces, at }) => begun(pieces, at, "new"),
  traced: ({ at }) => traced(STROKE, at, { zoom: 1, x: 0, y: 0 }),
  strokeOf: ({ target }) => strokeOf(target, STROKE, 1, simplified),
  throughAll: () => throughAll(TRAIL, 1),
  whileDrawing: ({ document, page, drawns }) => whileDrawing(document, page, { pen: {}, create: { ...drawns[0]!, id: "new" } }),
  simplified: () => simplified(TRAIL, 1),
  savePath: ({ document }) => savePath("curve", EDIT, { change: async () => 1, remove: async () => 1 })({ document, revision: 0 }),
  withTool: ({ selected }) => withTool({ selected }, "pen"),
  numbered: ({ selected }) => numbered("画面", selected),
  workingOn: ({ page, selected }) => workingOn({ page: "other", selected }, page.id),
  pressOn: ({ page, presses }) => presses.map((press) => pressOn({ ...press, page: "other" }, page.id)),
  placedOn: ({ page, selected }) => placedOn({ page: page.id, selected }, { page: page.id }, selected),
  pageOf: ({ document, page }) => pageOf(document, page.id),
  layersOf: ({ document, page }) => layersOf(document, page),
  rowsOf: ({ layers, opened }) => rowsOf(layers, opened),
  ancestorsOf: ({ layers, selected }) => ancestorsOf(layers, selected),
  opening: ({ opened, selected }) => opening(opened, selected, false),
  sameRows: ({ rows }) => sameRows(rows, [...rows]),
  picked: ({ layers, selected }) => picked(layers, selected, "list", true),
  heightIn: ({ rows }) => heightIn({ top: 0, height: rows.length }, 0, 1),
  lineIn: ({ rows }) => lineIn(rows.length, 0, 1),
  heldRow: ({ layers, row }) => heldRow(layers, row),
  pulled: ({ row }) => pulled(row, 1, 1),
  dragOn: ({ row, rows }) => dragOn(row, [...rows], false),
  endsDrag: () => endsDrag(true, { detail: 1 }),
  dropAt: ({ layers, rows, opened, row }) => [0, 1.5, rows.length].map((at) => dropAt(layers, rows, opened, row.ids, at)),
  actionsOf: ({ layers, selected }) => actionsOf(layers, selected),
  editable: ({ layers, selected }) => editable(layers, selected),
  marked: ({ layers, selected }) => marked(layers, selected),
  targetsIn: ({ layers, selected }) => targetsIn(layers, selected),
  menuTargets: ({ layers, selected }) => menuTargets(layers, selected),
  detachable: ({ layers, selected }) => detachable(layers, selected),
  clickedRow: () => clickedRow({ pressed: "list", under: "list" }),
  menuRow: () => menuRow({ pressed: "list", under: "list" }),
  forgetArrived: ({ layers, selected }) => forgetArrived(new Map(selected.map((id) => [id, []])), layers),
  regrouped: ({ page, layers, selected }) => regrouped({ page: page.id, layers: new Map() }, { page: page.id, layers }, selected),
  ungrouped: ({ layers, selected }) => ungrouped(layers, selected),
  draggedInVain: ({ flowing, flowingPieces, selected }) => draggedInVain(flowing, flowingPieces, selected, "item0"),
  arrangedInVain: ({ flowing, flowingPieces, selected }) => arrangedInVain(flowing, flowingPieces, selected),
  reasonFor: ({ flowing, flowingPieces, selected }) => reasonFor(flowing, flowingPieces, selected),
  labelAt: ({ outlines }) => labelAt({ left: 0, top: 0, ...outlines[0]! }, { width: 1, height: 1 }, { width: 100, height: 100 }),
  fading: () => fading(() => false, () => {}).stop(),
};

test("すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む", () => {
  const [once, twice] = [everythingSelected(100), everythingSelected(200)];
  const multiplied = Object.entries(calls).flatMap(([name, call]) => {
    const [before, after] = [once, twice].map((sample) => readsIn(() => call(sample)));
    return after! <= before! * 2.5 ? [] : [`${name} は ${before} 回から ${after} 回に増えた`];
  });
  assert.deepEqual(
    multiplied,
    [],
    `要素と選んだ要素の数を 2 倍にすると、要素の一覧を読む回数が 2.5 倍を超える: ${multiplied.join("、")}。` +
      "選んだ要素ごとに、全要素の一覧（pieces、outlines、document.elements、page.children と、その写しなど）を探している。" +
      "直し方: 一覧は、選んだ要素の繰り返しの外で 1 回だけ読み、識別子から引ける Map か Set にして、繰り返しの中では get か has で引く。" +
      "例は、frontend/editor/tools/selection.ts の outlinesOf と outermost である",
  );
});

function readsMoving(count: number, sample: (number: number) => [Element, Element], height: number) {
  const numbers = Array.from({ length: count }, (_, number) => number);
  const elements = numbers.flatMap((number) => sample(number).map((element, index) => [`${["moved", "other"][index]}${number}`, element]));
  const moving = numbers.map((number) => `moved${number}`);
  const screen = element(5000, 0, 390, height, { frame: { mode: "" }, children: numbers.map((number) => `other${number}`) });
  const document = file({ ...Object.fromEntries(elements), screen }, ["screen", ...moving]);
  const pieces = piecesOf(document, document.pages![0]);
  return readsIn(() => shiftsInto(document, document.pages![0]!, pieces, moving, { parent: "screen" }));
}

test("一覧で移す要素と、移した先の要素が 2 倍になっても、読む回数は 2.5 倍を超えない", () => {
  const grid = (number: number) => [(number % 8) * 48, Math.floor(number / 8) * 48] as const;
  const samples: { [name: string]: (number: number) => [Element, Element] } = {
    "小さい要素を隠す": (number) => [element(number % 7, number % 5, 40, 40, rectangle()), element(...grid(number), 8, 8, rectangle())],
    "大きい要素に隠れる": (number) => [element(number % 7, number % 5, 40, 40, rectangle()), element(...grid(number), 60, 60, rectangle())],
    "何も隠さず、半分は 1 個ずつ寄せる": (number) => [element((number % 2) * 2000, Math.floor(number / 2) * 12, 40, 10, rectangle()), element(grid(number)[0] + 42, grid(number)[1] + 42, 4, 4, rectangle())],
  };
  for (const [name, sample] of Object.entries(samples)) {
    const [few, many] = [200, 400].map((count) => readsMoving(count, sample, count * 6));
    assert.ok(many! <= few! * 2.5, `${name}: 200 個で ${few} 回、400 個で ${many} 回読む。直し方: 移す要素ごとに、ほかの要素を全部は調べず、近くにあるものだけを調べる`);
  }
});

test("一覧で、画面とほぼ同じ大きさの要素を移しても、同じ要素を何度も調べない", () => {
  const reads = readsMoving(100, (number) => [element(number % 7, number % 5, 380, 830, rectangle()), element(number % 9, (number * 3) % 11, 385 - (number % 4), 836 - (number % 3), rectangle())], 844);
  assert.ok(reads <= 100_000, `100 個を、100 個ある画面へ移すと、${reads} 回読む。直し方: 多くの升にかかる要素は、升ごとではなく、1 つの一覧で 1 回だけ調べる`);
});

const NOT_WHILE_MOVING = ["shiftsInto", "Unfit", "fit", "fitVariable", "sizeAt", "saveChanges", "save", "keeping", "finishing", "fontsIn", "checkingOnce", "placesOf", "choosable", "replaced", "saveReplaced", "lookAt", "besideGroup", "placedIn", "combinationOf", "sendCombined"];

test("frontend/editor/tools と、レイヤーの一覧の関数は、すべて読む回数の見本に入れる", async () => {
  const sources = [...globSync("*.ts", { cwd: import.meta.dirname, exclude: ["*.test.ts", "sample.ts"] }), "../panels/layers.ts"];
  const modules = await Promise.all(sources.map((source) => import(join(import.meta.dirname, source))));
  const functions = modules.flatMap((module) => Object.keys(module).filter((name) => typeof module[name] === "function"));
  assert.deepEqual(
    functions.filter((name) => !calls[name] && !NOT_WHILE_MOVING.includes(name)),
    [],
    "読む回数を確かめていない関数がある。直し方: frontend/editor/tools/reads.test.ts の calls に、everythingSelected の要素をすべて渡して呼ぶ行を足す。カーソルを動かしている間は動かない関数（例: 離したときと、保存するときだけ動く関数）なら、NOT_WHILE_MOVING に足す",
  );
});

test("Canvas.tsx と Frames.tsx は、要素の一覧の中を自分で探さない", () => {
  const search = "flatMap|filter|find\\w*|some|every|forEach|reduce\\w*|includes|indexOf|lastIndexOf";
  const searchesIn = (path: string, methods: string) =>
    readFileSync(join(import.meta.dirname, path), "utf8").match(new RegExp(`^.*(?:\\.(?:${methods})\\b|\\bArray\\.from\\b|\\b(?:for|while) \\().*$`, "gm")) ?? [];
  assert.deepEqual(
    [...searchesIn("../canvas/Canvas.tsx", `${search}|map`), ...searchesIn("Frames.tsx", search)],
    [],
    "部品の中の繰り返しは、カーソルを動かすたびに走るのに、読む回数を試験で確かめられない。" +
      "直し方: 繰り返しを frontend/editor/tools の関数に移し、選んだ要素の一覧を 1 回の呼び出しで渡す（例: selection.ts の outlinesOf）。" +
      "その関数を、frontend/editor/tools/reads.test.ts の calls に足す",
  );
});
