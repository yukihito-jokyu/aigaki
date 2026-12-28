import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element, Vertex } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { extentOf, nearestOn, type PathShape } from "../../render/path.ts";
import { dragInView, dragTo, withRects } from "./gestures.ts";
import { canClose, closing, commanded, edited, isStarting, leaving, type PathEdit, type Pen, type PenPress, penPressAt, pointKept, pointOf, pressedWith, pulledTo, rectsOf, savePath, startOrder, type Step, stepOf, stepped, targetOf } from "./pen.ts";
import { corner, drop, element, everyKind, file, layout, rectangle, stroke } from "./sample.ts";
import { piecesOf } from "./selection.ts";
import { withDrawn } from "./shapes.ts";

type At = [number, number];
type State = { document: Contents; selected: string[]; pen: Pen };

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const pages = (document: Contents) => piecesOf(document, document.pages![0]);
const targeted = ({ document, selected, pen }: State) => targetOf(document, pages(document), selected, pen);

function drawing(document: Contents, selected: string[] = [], zoom = 1) {
  let now: State = { document, selected, pen: {} };
  const history: Contents[] = [];
  const starts = startOrder();
  let revision = 7;
  let sent = 0;
  const change = (next: Contents) => {
    revision++;
    history.push(now.document);
    now = { ...now, document: next };
  };
  const take = ({ pen, selected, create, edit }: Step) => {
    if (pen?.drawing && pen.drawing.id !== now.pen.drawing?.id) starts.placed(revision);
    now = { ...now, pen: pen ?? now.pen, selected: selected ?? now.selected };
    if (create) change(withDrawn(now.document, now.document.pages![0]!, create));
    if (!edit) return;
    const { document } = now;
    void savePath(now.selected[0]!, edit, {
      change: async (_, rects) => {
        change(withRects(document, rects));
        return ++sent;
      },
      remove: async (_, [id]) => {
        const { [id!]: _gone, ...elements } = document.elements!;
        change({ ...document, elements, pages: document.pages!.map((page) => ({ ...page, children: page.children!.filter((child) => child !== id) })) });
        return ++sent;
      },
    })({ document, revision: 0 });
  };
  const pressed = ([x, y]: At, to?: At) => {
    const press = penPressAt(targeted(now), pages(now.document), { x, y }, zoom, "new");
    return to ? dragTo(press, { x: to[0], y: to[1] }, zoom) : press;
  };
  const drawn = {
    press(at: At, to?: At) {
      take(stepOf(targeted(now), now.pen, pressed(at, to), zoom));
      return drawn;
    },
    returned(at: At, away: At, [x, y]: At) {
      take(stepOf(targeted(now), now.pen, dragTo(pressed(at, away), { x, y }, zoom), zoom));
      return drawn;
    },
    preview(at: At, to?: At) {
      const step = stepOf(targeted(now), now.pen, pressed(at, to), zoom);
      const document = stepped(now.document, now.document.pages![0]!, targeted(now), step);
      return targeted({ document, selected: step.selected ?? now.selected, pen: step.pen ?? now.pen });
    },
    remove() {
      take(commanded("delete", targeted(now), now.pen)!);
      return drawn;
    },
    undo() {
      if (starts.isLast(now.pen, revision)) now = { ...now, selected: [], pen: {} };
      else {
        const document = history.pop()!;
        now = { ...now, document, pen: pointKept(document, now.selected, now.pen) };
        starts.undone(revision, ++revision);
      }
      return drawn;
    },
    rename() {
      change({ ...now.document, name: `${now.document.name}!` });
      return drawn;
    },
    close(closed: boolean) {
      take(closing(targeted(now)!, now.pen, closed));
      return drawn;
    },
    edit(edit: (at: NonNullable<ReturnType<typeof pointOf>>) => PathEdit) {
      take({ edit: edit(pointOf(targeted(now)!)!) });
      return drawn;
    },
    target: () => plain(targeted(now)),
    points: () => plain(targeted(now)!.shape.points),
    point: () => plain(targeted(now)!.shape.points[targeted(now)!.point ?? -1]),
    changes: () => history.length,
    now: () => now,
    state() {
      const target = targeted(now);
      return !target ? "なし" : isStarting(target) ? "始めの点" : target.live ? "描いている" : "編集";
    },
  };
  return drawn;
}

const empty = () => file({}, []);
const smooth = (x: number, y: number, dx: number, dy: number): Vertex => ({ x, y, before: { x: x - dx, y: y - dy }, after: { x: x + dx, y: y + dy }, smooth: true });
const pathed = (shape: PathShape, more: object = {}) => {
  const { x, y, width, height } = extentOf(shape);
  return file({ path: element(x, y, width, height, { path: { stroke, opacity: 100, ...shape, ...more } }) }, ["path"]);
};
const triangle = { points: [corner(100, 100), corner(200, 100), corner(200, 180)], closed: true };
const cup: PathShape = { points: [corner(100, 100), smooth(160, 160, 30, 0), corner(220, 100)], closed: false };

test("ペンの状態は、点を押す、消す、取り消す、開く、閉じるで、設計書の図のとおりに移り変わる", () => {
  const start = () => drawing(empty()).press([10, 10]);
  const two = () => start().press([60, 10]);
  const three = () => two().press([60, 50]);
  const editing = () => drawing(pathed({ points: [corner(100, 100), corner(200, 100)], closed: false }), ["path"]);
  const moves: [string, string, () => { state: () => string }, string][] = [
    ["なし", "キャンバスを押す", start, "始めの点"],
    ["始めの点", "delete", () => start().remove(), "なし"],
    ["始めの点", "取り消し", () => start().undo(), "なし"],
    ["始めの点", "その後に変えた、ほかの所を取り消す", () => start().rename().rename().undo().undo(), "始めの点"],
    ["始めの点", "その後の変更をすべて取り消してから、もう一度取り消す", () => start().rename().rename().undo().undo().undo(), "なし"],
    ["始めの点", "同じ所を押す", () => start().press([11, 9]), "始めの点"],
    ["始めの点", "2 つ目の点を押す", two, "描いている"],
    ["描いている", "2 つ目の点を取り消す", () => two().undo(), "始めの点"],
    ["描いている", "2 つ目の点と始めの点を取り消す", () => two().undo().undo(), "なし"],
    ["描いている", "2 つ目の点を消したことを取り消す", () => two().remove().undo(), "描いている"],
    ["描いている", "2 つ目の点を消す", () => two().remove(), "始めの点"],
    ["描いている", "2 つ目の点を消して、続きを押す", () => two().remove().press([10, 90]), "描いている"],
    ["描いている", "続きの点を押す", three, "描いている"],
    ["描いている", "最後の点を消す", () => three().remove(), "描いている"],
    ["描いている", "最後の点を動かす", () => three().press([60, 50], [70, 60]), "描いている"],
    ["描いている", "始めの点を押して閉じる", () => three().press([10, 10]), "編集"],
    ["描いている", "閉じるを押す", () => three().close(true), "編集"],
    ["描いている", "もう押してある「開く」を押す", () => three().close(false), "描いている"],
    ["描いている", "途中の点を押す", () => three().press([60, 10]), "編集"],
    ["描いている", "線を押す", () => three().press([30, 10]), "編集"],
    ["編集", "何もない所を押す", () => editing().press([150, 300]), "始めの点"],
    ["始めの点", "次のパスの 2 つ目の点を押す", () => editing().press([150, 300]).press([190, 300]), "描いている"],
    ["編集", "点を動かす", () => editing().press([200, 100], [220, 120]), "編集"],
    ["編集", "線に点を足す", () => editing().press([150, 100]), "編集"],
    ["編集", "開く", () => three().press([10, 10]).close(false), "編集"],
    ["編集", "描いていて閉じたことを取り消す", () => three().press([10, 10]).undo(), "描いている"],
    ["編集", "2 つある点の 1 つを消す", () => editing().press([200, 100]).remove(), "なし"],
    ["なし", "消したパスを取り消しで戻す", () => editing().press([200, 100]).remove().undo(), "編集"],
  ];
  for (const [from, act, run, to] of moves) assert.equal(run().state(), to, `${from}: ${act}`);
});

test("Escape か Enter を押すたびに、始めの点を消す、描き終える、選択のツールに戻る、のどれか 1 つだけをする", () => {
  assert.deepEqual(leaving(drawing(empty()).press([10, 10]).target()), { pen: {}, selected: [] });
  const drawn = drawing(empty()).press([10, 10]).press([60, 10]).press([60, 50]);
  const { pen, ...rest } = leaving(drawn.target())!;
  assert.deepEqual(rest, {}, "描いた線は変えない");
  const target = targeted({ ...drawn.now(), pen: pen! })!;
  assert.deepEqual([target.live, target.point], [false, 2], "最後の点を選んだまま、点の編集に移る");
  assert.deepEqual([leaving(target), leaving(undefined)], [undefined, undefined]);
});

test("押すと角、引くとなめらかな点を置き、直線と曲線をつないで、閉じた図形まで描ける", () => {
  const shape = drawing(empty()).press([10.4, 10.4]).press([60, 10]).press([60, 60], [40, 80.4]);
  assert.deepEqual(shape.points(), [corner(10, 10), corner(60, 10), { x: 60, y: 60, before: { x: 80, y: 39.6 }, after: { x: 40, y: 80.4 }, smooth: true }]);
  assert.equal(shape.target()!.shape.closed, false);
  assert.deepEqual([shape.press([10, 10]).target()!.shape.closed, shape.points().length, shape.target()!.point], [true, 3, 0]);
  assert.equal(shape.changes(), 3, "始めの点のほかは、点 1 つと、閉じるのに、1 件ずつ");
  const curved = drawing(empty()).press([10, 10], [10, 40]).press([60, 10]);
  assert.deepEqual(curved.points(), [smooth(10, 10, 0, 30), corner(60, 10)], "始めの点も、引くと曲がる");
  const { path, ...box } = curved.now().document.elements!.new!;
  assert.deepEqual([path!.stroke, path!.fill, path!.opacity, box.x, box.y, box.width], [{ color: { direct: { r: 29, g: 36, b: 51, a: 255 } }, width: 1 }, undefined, 100, 10, 10, 50]);
  assert.deepEqual(drawing(empty()).press([10, 10], [13, 13]).press([60, 10]).points()[0], corner(10, 10), "画面の上で 4 ポイントに満たなければ角");
  assert.equal(drawing(empty(), [], 2).press([10, 10], [12, 10]).press([60, 10]).points()[0]!.smooth, true);
});

test("拡大していても、画面の上で 4 ポイント以上引いて離せば、制御点を、引いた向きと長さのとおりに置く。それより近くで離せば、角にする", () => {
  const near = () => drawing(empty(), [], 16);
  const placed = near().press([10.4, 10], [10.7, 10.2]).press([13, 10]);
  assert.deepEqual(placed.points()[0], smooth(10, 10, 0.3, 0.2), "制御点が点と重なると、つかめない");
  const point = placed.press([10, 10]);
  assert.deepEqual(point.press([10.3, 10.2], [10.7, 10.4]).points()[0]!.after, { x: 10.7, y: 10.4 }, "引いて動かしても同じ");
  assert.deepEqual(near().press([10, 10], [10.3, 10]).press([13, 10]).points()[0]!.smooth, true);
  const back = drawing(empty());
  assert.deepEqual(back.press([10, 10]).press([60, 10]).returned([60, 60], [90, 60], [61, 61]).points()[2], corner(60, 60), "離れてから、点のそばへ戻した");
});

test("とても拡大していて、座標が最後の点と同じになる所を押しても、点を重ねない", () => {
  const started = drawing(empty(), [], 64).press([10, 10]).press([10.2, 10]);
  assert.deepEqual([started.state(), started.changes()], ["始めの点", 0]);
  const drawn = started.press([10.7, 10]).press([11.4, 10.4]);
  assert.deepEqual([drawn.points(), drawn.state()], [[corner(10, 10), corner(11, 10)], "描いている"]);
});

test("始めの点は、押した所で一番手前のフレームの中に、その座標で置く。フレームが消えたら、描くのをやめる", () => {
  const shape = drawing(everyKind()).press([250, 120.4]).press([280, 140]);
  assert.deepEqual([shape.now().document.elements!.screen!.children!.at(-1), shape.points()], ["new", [corner(150, 20), corner(180, 40)]]);
  assert.deepEqual(shape.target()!.origin, { x: 100, y: 100 });
  const onRectangle = drawing(everyKind()).press([120, 120]).press([150, 130]);
  assert.deepEqual([onRectangle.now().document.elements!.screen!.children!.at(-1), onRectangle.points()], ["new", [corner(20, 20), corner(50, 30)]], "長方形の上から描いても、長方形の中には入れない");
  const { document, selected, pen } = drawing(everyKind()).press([250, 120]).now();
  const { screen: _, ...elements } = document.elements!;
  assert.equal(targeted({ document: { ...document, elements, pages: [{ ...document.pages![0]!, children: ["front"] }] }, selected, pen }), undefined);
});

test("点は 6 ポイント以内で一番近いもの、線は 4 ポイント以内か太さの中をつかむ。制御点は、選んだ点のものだけをつかめる", () => {
  const grabs = (document: Contents, places: At[], zoom = 1, pen: Pen = {}) => {
    const target = targeted({ document, selected: ["path"], pen });
    return places.map(([x, y]) => {
      const { grab } = penPressAt(target, [], { x, y }, zoom, "new");
      return "index" in grab ? `${grab.on} ${grab.index}${"side" in grab ? ` ${grab.side}` : ""}` : grab.on;
    });
  };
  assert.deepEqual(grabs(pathed(triangle), [[106, 100], [107, 100], [197, 104], [150, 104], [150, 105]]), ["point 0", "side 0", "point 1", "side 0", "start"]);
  assert.deepEqual([grabs(pathed(triangle), [[112, 100], [150, 107]], 0.5), grabs(pathed(triangle), [[104, 100], [150, 103]], 2)], [["point 0", "side 0"], ["side 0", "start"]]);
  const thick = { stroke: { ...stroke, width: 40 } };
  assert.deepEqual(grabs(pathed(cup, thick), [[92, 100], [105, 118]]), ["point 0", "side 0"], "線の端の外は、点をつかむ");
  assert.deepEqual(grabs(pathed(cup), [[190, 160]]), ["start"]);
  assert.deepEqual(grabs(pathed(cup), [[190, 160], [130, 160], [162, 160]], 1, { point: { index: 1, of: 3 } }), ["handle 1 after", "handle 1 before", "point 1"]);
  assert.deepEqual(grabs(pathed(cup), [[190, 160]], 1, { point: { index: 1, of: 4 } }), ["start"], "点の数が変わったら、選んでいない");
  const close = { points: [corner(100, 100), corner(108, 100), corner(108, 150)], closed: false };
  assert.deepEqual(grabs(pathed(close), [[103, 100], [105, 100]]), ["point 0", "point 1"]);
});

test("点を引くと、制御点も一緒に動く。ほかの点は動かず、枠は、いまの点から求め直す", () => {
  const moved = drawing(pathed(cup), ["path"]).press([161, 160], [181.4, 190]);
  assert.deepEqual(moved.points(), [corner(100, 100), smooth(180, 190, 30, 0), corner(220, 100)]);
  assert.deepEqual(moved.target()!.point, 1);
  const { x, y, width, height } = moved.now().document.elements!.path!;
  assert.deepEqual([x, y, width, height], [100, 100, 120, 90]);
  const pressed = drawing(pathed(cup), ["path"]).press([160, 160]);
  assert.deepEqual([pressed.changes(), pressed.target()!.point], [0, 1], "押しただけなら、選ぶだけ");
  assert.deepEqual(drawing(pathed(cup), ["path"]).press([160, 160]).edit((at) => ({ at, move: { x: 150 } })).point(), smooth(150, 160, 30, 0), "欄で変えても同じ");
});

test("なめらかな点の制御点を引くと、反対側は長さを変えずに一直線になる向きへ回る。角の点では、引いた側だけが動く", () => {
  const long = { ...cup, points: [cup.points[0]!, { ...cup.points[1]!, before: { x: 100, y: 160 } }, cup.points[2]!] };
  assert.deepEqual(drawing(pathed(long), ["path"]).press([160, 160]).press([190, 160], [160, 200]).point(), { x: 160, y: 160, before: { x: 160, y: 100 }, after: { x: 160, y: 200 }, smooth: true });
  assert.deepEqual(drawing(pathed(long), ["path"]).press([160, 160]).press([100, 160], [160, 100]).point(), { x: 160, y: 160, before: { x: 160, y: 100 }, after: { x: 160, y: 190 }, smooth: true });
  const angled = { ...long, points: [long.points[0]!, { ...long.points[1]!, smooth: false }, long.points[2]!] };
  assert.deepEqual(drawing(pathed(angled), ["path"]).press([160, 160]).press([190, 160], [160, 200]).point(), { x: 160, y: 160, before: { x: 100, y: 160 }, after: { x: 160, y: 200 }, smooth: false });
  assert.deepEqual(drawing(pathed(long), ["path"]).press([160, 160]).press([190, 160], [162, 162]).point(), { x: 160, y: 160, before: { x: 100, y: 160 }, smooth: false }, "点のそばで離すと、制御点を消す");
});

test("線を押すと、形を変えずに点を足して選ぶ。曲線ではなめらか、直線では角にする。引くと、足した点を動かす", () => {
  for (const shape of [triangle, cup, { ...cup, closed: true }, { ...drop, points: drop.points.map(({ before, after, ...at }) => ({ ...at, x: at.x + 100, ...(before && { before: { ...before, x: before.x + 100 } }), ...(after && { after: { ...after, x: after.x + 100 } }) })) }]) {
    for (const [side, t] of shape.points.slice(shape.closed ? 0 : 1).flatMap((_, i) => [[i, 0.3], [i, 0.7]] as const)) {
      const split = edited(shape, { split: side, t, of: shape.points.length });
      assert.equal(split.points.length, shape.points.length + 1);
      for (let i = 0; i < 40; i++) {
        const at = { x: 90 + ((i * 37) % 140), y: ((i * 53) % 180) };
        assert.ok(Math.abs(nearestOn(shape, at).distance - nearestOn(split, at).distance) < 0.05, JSON.stringify([shape, side, t, at]));
      }
    }
  }
  const straight = drawing(pathed(triangle), ["path"]).press([150, 101]);
  assert.deepEqual([straight.point(), straight.target()!.point, straight.changes()], [corner(150, 100), 1, 1]);
  const last = drawing(pathed(triangle), ["path"]).press([150, 140]);
  assert.deepEqual([last.point(), last.target()!.point], [corner(150, 140), 3], "最後の点と最初の点の間");
  const curved = drawing(pathed(cup), ["path"]).press([145, 159]).point()!;
  assert.deepEqual([curved.smooth, !!curved.before, !!curved.after], [true, true, true]);
  const pulled = drawing(pathed(triangle), ["path"]).press([150, 100], [150, 60.4]);
  assert.deepEqual([pulled.point(), pulled.changes()], [corner(150, 60), 1]);
});

test("角をなめらかにすると、制御点を一直線にそろえ、ない側には付ける。角に戻しても、制御点は残す", () => {
  const smoothed = (shape: PathShape, at: At) => drawing(pathed(shape), ["path"]).press(at).edit((at) => ({ at, smooth: true })).point();
  const flat = { points: [corner(100, 100), corner(160, 160), corner(220, 100)], closed: false };
  assert.deepEqual(smoothed(flat, [160, 160]), { x: 160, y: 160, before: { x: 131.715729, y: 160 }, after: { x: 188.284271, y: 160 }, smooth: true });
  const angled = { ...flat, points: [flat.points[0]!, { ...corner(160, 160), before: { x: 160, y: 140 }, after: { x: 190, y: 160 } }, flat.points[2]!] };
  const aligned = smoothed(angled, [160, 160])!;
  const [toBefore, toAfter] = [aligned.before!, aligned.after!].map(({ x, y }) => ({ x: x - 160, y: y - 160 }));
  assert.ok(Math.abs(toBefore!.x * toAfter!.y - toBefore!.y * toAfter!.x) < 1e-3 && toBefore!.x * toAfter!.x < 0, "一直線");
  assert.deepEqual([toBefore!, toAfter!].map(({ x, y }) => Math.round(Math.hypot(x, y))), [20, 30], "長さは変えない");
  const single = { ...flat, points: [flat.points[0]!, { ...corner(160, 160), after: { x: 160, y: 190 } }, flat.points[2]!] };
  assert.deepEqual(smoothed(single, [160, 160]), { x: 160, y: 160, before: { x: 160, y: 131.715729 }, after: { x: 160, y: 190 }, smooth: true });
  assert.deepEqual(smoothed(flat, [100, 100]), { x: 100, y: 100, before: { x: 80, y: 80 }, after: { x: 120, y: 120 }, smooth: true }, "開いた線の端では、反対側と同じ長さにする");
  assert.equal(!!smoothed({ ...flat, closed: true }, [100, 100])!.before, true, "閉じていれば、最初の点にも両側に付ける");
  const twoSided = smoothed({ points: [corner(100, 100), { ...corner(160, 100), after: { x: 160, y: 140 } }], closed: true }, [100, 100])!;
  assert.deepEqual([twoSided.before, twoSided.after], [{ x: 100, y: 120 }, { x: 100, y: 80 }].sort((a, b) => (twoSided.before!.y - a.y) ** 2 - (twoSided.before!.y - b.y) ** 2), "隣が 1 つだけなら、その向きに直角にする");
  const doubled = { points: [corner(100, 100), corner(100, 100), corner(160, 100)], closed: false };
  assert.deepEqual(edited(doubled, { at: { index: 1, of: 3 }, smooth: true }).points[1], smooth(100, 100, 20, 0), "隣の点と重なっていても、両側に付ける");
  const back = drawing(pathed(cup), ["path"]).press([160, 160]).edit((at) => ({ at, smooth: false }));
  assert.deepEqual(back.point(), { ...smooth(160, 160, 30, 0), smooth: false });
});

test("端の点をなめらかにしてから、続きを描くか閉じても、その点は折れない", () => {
  const smoothLast = drawing(empty()).press([10, 10]).press([100, 10]).edit((at) => ({ at, smooth: true }));
  assert.deepEqual(smoothLast.press([100, 90]).points()[1], smooth(100, 10, 30, 0));
  const smoothFirst = drawing(pathed({ points: [corner(100, 100), corner(190, 100), corner(190, 180)], closed: false }), ["path"]).press([100, 100]).edit((at) => ({ at, smooth: true })).close(true);
  assert.deepEqual([smoothFirst.target()!.shape.closed, smoothFirst.points()[0]], [true, smooth(100, 100, 30, 0)]);
});

test("閉じるのは、点が 3 つ以上あるか、曲がっているときだけにする。囲む所がなくなったら、開く", () => {
  const two = { points: [corner(100, 100), corner(200, 100)], closed: false };
  const lens = { points: [{ ...corner(100, 100), after: { x: 150, y: 50 } }, corner(200, 100)], closed: true };
  assert.deepEqual([two, lens, cup].map(canClose), [false, true, true]);
  assert.equal(drawing(pathed(two), ["path"]).close(true).changes(), 0);
  assert.equal(drawing(empty()).press([10, 10]).press([60, 10]).press([10, 10]).state(), "編集");
  assert.equal(drawing(pathed(triangle), ["path"]).press([200, 180]).remove().target()!.shape.closed, false, "点を消して、まっすぐな 2 点になった");
  assert.equal(drawing(pathed(lens), ["path"]).press([100, 100]).press([150, 50], [101, 101]).target()!.shape.closed, false, "制御点を消して、まっすぐな 2 点になった");
  const opened = drawing(pathed(triangle), ["path"]).press([200, 100]).close(false);
  assert.deepEqual([opened.target()!.shape, opened.target()!.point], [{ ...triangle, closed: false }, 1]);
});

test("delete は、選んだ点だけを消し、選んでいなければ何もしない。始めの点だけがあるときは、複製なども何もしない", () => {
  const editing = drawing(pathed(cup), ["path"]);
  const { pen } = editing.now();
  assert.deepEqual(commanded("delete", editing.target(), pen), { pen }, "点を選んでいない");
  assert.deepEqual(editing.press([160, 160]).remove().points(), [corner(100, 100), corner(220, 100)]);
  assert.deepEqual(["duplicate", undefined].map((command) => commanded(command, editing.target(), pen)), [undefined, undefined], "パスの操作は、パスに届ける");
  const start = drawing(empty()).press([10, 10]);
  assert.deepEqual(commanded("duplicate", start.target(), start.now().pen), { pen: start.now().pen });
  assert.equal(commanded("delete", undefined, pen), undefined, "パスのほかを選んでいる");
});

test("取り消しで点の数が変わったら、選んだ点を外す。もう一度取り消して数が戻っても、別の点を選ばない", () => {
  const four = () => drawing(pathed({ points: [corner(100, 100), corner(200, 100), corner(300, 100), corner(400, 100)], closed: false }), ["path"]);
  const chosen = four().press([150, 100]).press([400, 100]).remove().press([200, 100]);
  assert.deepEqual([chosen.points().length, chosen.point()], [4, corner(200, 100)]);
  assert.deepEqual([chosen.undo().points().length, chosen.target()!.point], [5, undefined]);
  assert.deepEqual([chosen.undo().points().length, chosen.target()!.point], [4, undefined]);
  assert.deepEqual(four().press([200, 100], [200, 130]).undo().point(), corner(200, 100), "動かしたことを取り消しても、選んだままにする");
});

test("点を引いている途中で、ボタンを離した通知が届かないか、Escape で戻るか、ページが替わったら、やめる", () => {
  const { document, selected, pen } = drawing(pathed(cup), ["path"]).press([160, 160]).now();
  const target = targeted({ document, selected, pen });
  const held = { press: penPressAt(target, [], { x: 160, y: 160 }, 1, "new"), cursor: { x: 0, y: 0 }, page: "a", pen };
  assert.deepEqual(pulledTo(held, { x: 10, y: 0 }, true), { ...held, press: { ...held.press, moved: true }, cursor: { x: 10, y: 0 } });
  assert.equal(pulledTo(held, { x: 10, y: 0 }, false), undefined, "ボタンを押していない動き");
  assert.equal(pressedWith(held, pen, "a"), held);
  assert.equal(pressedWith(held, pen, "b"), undefined, "別のページ");
  assert.equal(pressedWith(held, pen, undefined), undefined, "モーダルに覆われて、ページを渡されない");
  const handle = { ...held, press: penPressAt(target, [], { x: 190, y: 160 }, 1, "new") };
  assert.deepEqual(handle.press.grab, { on: "handle", index: 1, side: "after" });
  assert.deepEqual([pressedWith(handle, pen, "a"), pressedWith(handle, pen, undefined)], [handle, undefined], "引いている制御点も、モーダルに覆われたらやめる");
  assert.equal(pressedWith(held, undefined, "a"), undefined, "選択のツールに戻った");
  const live = drawing(empty()).press([10, 10]).press([60, 10]);
  const pulling = { ...held, pen: live.now().pen };
  assert.deepEqual([pressedWith(pulling, live.now().pen, "a"), pressedWith(pulling, leaving(live.target())!.pen, "a")], [pulling, undefined], "描き終えた");
});

test("点と制御点を引いている途中で表示を動かすと、カーソルが止まっていても、カーソルの下まで引く。押しただけなら、押しただけのままにする", () => {
  const { document, selected, pen } = drawing(pathed(cup), ["path"]).press([160, 160]).now();
  const target = targeted({ document, selected, pen });
  const [pressed, cursor] = [{ x: 30, y: 30 }, { x: 60, y: 20 }];
  for (const [kind, at] of [["点", { x: 160, y: 160 }], ["制御点", { x: 190, y: 160 }], ["次のパスの始めの点", { x: 400, y: 400 }]] as const) {
    const press = penPressAt(target, [], at, 1, "new");
    for (const view of [{ x: 130, y: 130, zoom: 1 }, { x: 170, y: 110, zoom: 1 }, { x: 150, y: 150, zoom: 2 }]) {
      const under = { x: view.x + cursor.x / view.zoom, y: view.y + cursor.y / view.zoom };
      const step = (now: PenPress) => stepOf(target, pen, now, view.zoom);
      assert.deepEqual(step(dragInView(pulledTo({ press, cursor: pressed, page: "a", pen }, cursor, true)!, view)), step({ ...press, to: under, moved: true }), `${kind} ${JSON.stringify(view)}`);
      assert.deepEqual(step(dragInView(pulledTo({ press, cursor: pressed, page: "a", pen }, { x: 32, y: 30 }, true)!, view)), step(press), `押しただけ ${kind} ${JSON.stringify(view)}`);
    }
  }
});

test("点の追加、移動、削除、制御点、種類、開閉は、どれも 1 回の取り消しで戻る", () => {
  const document = pathed(cup);
  const before = drawing(document, ["path"]).points();
  const acts: [string, (shape: ReturnType<typeof drawing>) => ReturnType<typeof drawing>][] = [
    ["追加", (shape) => shape.press([145, 159])],
    ["移動", (shape) => shape.press([100, 100], [120, 90])],
    ["削除", (shape) => shape.press([100, 100]).remove()],
    ["制御点", (shape) => shape.press([160, 160]).press([190, 160], [190, 190])],
    ["角", (shape) => shape.press([160, 160]).edit((at) => ({ at, smooth: false }))],
    ["閉じる", (shape) => shape.close(true)],
  ];
  for (const [name, act] of acts) {
    const shape = act(drawing(document, ["path"]));
    assert.equal(shape.changes(), 1, name);
    assert.notDeepEqual(shape.target()!.shape, { points: before, closed: false }, name);
    assert.deepEqual(shape.undo().target()!.shape, { points: before, closed: false }, name);
  }
});

test("押している間に見せる形は、離した後の形と同じにする", () => {
  const three = () => drawing(empty()).press([10, 10]).press([60, 10]).press([60, 50]);
  const cases: [string, () => ReturnType<typeof drawing>, At, At?][] = [
    ["始めの点", () => drawing(everyKind()), [250, 120]],
    ["2 つ目の点", () => drawing(everyKind()).press([250, 120]), [280, 140], [290, 150]],
    ["続きの点", three, [10, 90]],
    ["閉じる", three, [10, 10]],
    ["線の上", () => drawing(pathed(cup), ["path"]), [145, 159], [140, 170]],
    ["点", () => drawing(pathed(cup), ["path"]), [100, 100], [110, 90]],
    ["制御点", () => drawing(pathed(cup), ["path"]).press([160, 160]), [190, 160], [190, 190]],
  ];
  for (const [name, start, at, to] of cases) assert.deepEqual(plain(start().preview(at, to)), start().press(at, to).target(), name);
});

test("引いている間に、点の数が変わるか、つかんだ線や制御点がなくなったら、何も変えない", () => {
  const target = (shape: PathShape, pen: Pen = {}) => targeted({ document: pathed(shape), selected: ["path"], pen });
  const chosen = { point: { index: 1, of: 3 } };
  const cases: [string, At, PathShape, PathShape, Pen][] = [
    ["点の数", [200, 100], triangle, { ...triangle, points: [...triangle.points, corner(120, 180)] }, {}],
    ["閉じていた線", [150, 140], triangle, { ...triangle, closed: false }, {}],
    ["制御点", [190, 160], cup, { ...cup, points: cup.points.map(({ x, y }) => corner(x, y)) }, chosen],
  ];
  for (const [name, [x, y], before, after, pen] of cases) {
    const press = dragTo(penPressAt(target(before, pen), [], { x, y }, 1, "new"), { x: x + 30, y: y + 30 }, 1);
    assert.ok(stepOf(target(before, pen), pen, press, 1).edit, name);
    assert.deepEqual(stepOf(target(after, pen), pen, press, 1), { pen }, name);
  }
});

test("点の変更は、最新の文書の点に当てる。パスがなくなっているか、点の数が違えば、送らない", async () => {
  const sent: unknown[] = [];
  const send = (document: Contents, edit: PathEdit) =>
    savePath("path", edit, {
      change: async (revision, changes) => sent.push(["change", revision, plain(changes)]),
      remove: async (revision, ids) => sent.push(["remove", revision, ids]),
    })({ document, revision: 7 });
  const at = { index: 1, of: 3 };
  assert.deepEqual([await send(file({}, []), { at, remove: true }), await send(file({ path: element(0, 0, 9, 9, rectangle()) }, ["path"]), { at, remove: true })], [7, 7]);
  assert.equal(await send(pathed(cup), { at: { index: 1, of: 4 }, remove: true }), 7);
  assert.equal(await send(pathed(triangle), { add: corner(0, 0) }), 7, "閉じた図形に、続きの点は足さない");
  assert.deepEqual(sent, []);
  await send(pathed(cup), { at: "last", move: { x: 230 } });
  await send(pathed({ points: cup.points.slice(1), closed: false }), { at: "last", remove: true });
  const { stroke: _, opacity: __, ...path } = pathed({ ...cup, points: [cup.points[0]!, cup.points[1]!, corner(230, 100)] }).elements!.path!.path as any;
  const box = extentOf({ ...cup, points: [cup.points[0]!, cup.points[1]!, corner(230, 100)] });
  const inside = path.points.map((at: Vertex) => plain({ ...at, x: at.x - box.x, y: at.y - box.y, ...(at.before && { before: { x: at.before.x - box.x, y: at.before.y - box.y } }), ...(at.after && { after: { x: at.after.x - box.x, y: at.after.y - box.y } }) }));
  assert.deepEqual(sent, [["change", 7, { path: { ...box, widthBy: "", path: { closed: false, points: inside } } }], ["remove", 7, ["path"]]]);
});

const listed = (width: number) => {
  const path = element(900, 900, 100, 50, { widthBy: "fill", path: { stroke, opacity: 100, points: [corner(0, 0), corner(100, 50)], closed: false } });
  return laidOut(file({ list: element(100, 100, width, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["path"] }), path }, ["list"]));
};

test("自動配置に並んだパスの点は、見えている形を基準に変え、幅か高さが変わった向きと、まっすぐになった向きだけを、固定にする", async () => {
  const moved = async (width: number, move: { x?: number; y?: number }) => {
    const document = listed(width);
    const edit: PathEdit = { at: "last", move };
    const rects = rectsOf(targeted({ document, selected: ["path"], pen: {} })!, edit);
    const sent: unknown[] = [];
    await savePath("path", edit, { change: async (_, changes) => sent.push(changes), remove: async () => 0 })({ document, revision: 0 });
    assert.deepEqual(sent, [rects], "見せる形と、送る形は同じ");
    const after = laidOut(withRects(document, rects)).elements!.path!;
    return { by: [rects.path!.widthBy, rects.path!.heightBy], after: [after.x, after.y, after.width, after.height], last: rects.path!.path!.points!.at(-1) };
  };
  const { origin, shape } = targeted({ document: listed(220), selected: ["path"], pen: {} })!;
  assert.deepEqual([origin, plain(shape.points)], [{ x: 100, y: 100 }, [corner(10, 10), corner(210, 60)]]);
  assert.deepEqual(await moved(220, { y: 110 }), { by: [undefined, ""], after: [10, 10, 200, 100], last: corner(200, 100) }, "高さだけ");
  assert.deepEqual(await moved(220, { x: 130 }), { by: ["", undefined], after: [10, 10, 120, 50], last: corner(120, 50) }, "幅だけ");
  assert.deepEqual(await moved(20, { y: 110 }), { by: ["", ""], after: [10, 10, 0, 100], last: corner(0, 100) }, "幅が残らないフレームの中");
});

test("自動配置のフレームの中に描くと、2 点目を置いたときから、最後に並ぶ", () => {
  const document = laidOut(drawing(listed(220)).press([150, 250]).press([180, 270]).now().document);
  assert.deepEqual(document.elements!.list!.children, ["path", "new"]);
  const { x, y, width, height } = document.elements!.new!;
  assert.deepEqual([x, y, width, height], [10, 70, 30, 20]);
});

test("点を編集できるのは、パスを 1 つだけ選んでいて、非表示でもロック中でもないときにする", () => {
  const target = (selected: string[], more: Partial<Element> = {}) => {
    const document = everyKind();
    document.elements!.drop = { ...document.elements!.drop!, ...more };
    return targeted({ document, selected, pen: {} })?.id;
  };
  assert.deepEqual([target(["drop"]), target(["drop", "curved"]), target(["shape"]), target([])], ["drop", undefined, undefined, undefined]);
  assert.deepEqual([target(["drop"], { hidden: true }), target(["drop"], { locked: true })], [undefined, undefined]);
  assert.deepEqual(targeted({ document: everyKind(), selected: ["drop"], pen: {} })!.shape.points[2], { x: 125, y: 190, before: { x: 135, y: 190 }, after: { x: 115, y: 190 }, smooth: true });
});
