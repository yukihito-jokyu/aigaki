import assert from "node:assert/strict";
import { test } from "node:test";
import type { Click } from "../render/document.ts";
import { arrived, begun, documentNow, drew, frontOf, hovers, isWaiting, motionIn, motionOf, type Playing, pressed, released, reloaded, restarted, unlessReplaced, waited, wheeled, whenSlow } from "./playing.ts";
import type { Design } from "./design.ts";
import type { Direction, Scroller } from "./screens.ts";

const fade: Click = { frame: "detail", effect: "fade", seconds: 0.2 };
const frame = { frame: { mode: "" } };
const having = (elements: object, hovers: Design["hovers"] = new Map()) => ({ document: { elements }, hovers }) as Design;
const buttons = {
  fade,
  slide: { ...fade, effect: "slide", seconds: 1 },
  instant: { ...fade, effect: "instant" },
  soon: { ...fade, seconds: 0 },
  back: { ...fade, frame: "list" },
  open: { ...fade, overlay: true },
  over: { ...fade, frame: "other", overlay: true, effect: "slide" },
  below: { ...fade, frame: "list", overlay: true },
  close: { effect: "fade", seconds: 0.2 },
  leave: { effect: "instant", seconds: 0.2 },
};
const design = having({ list: frame, detail: frame, other: frame, ...Object.fromEntries(Object.entries(buttons).map(([id, click]) => [id, { click }])) });
const list = drew(begun(design, "list"), 0, "list");

const press = (playing: Playing, down: string | undefined, up = down) => released(pressed(playing, down), up);
const land = (playing: Playing) => arrived(playing, motionIn(playing)!);
const go = (playing: Playing, ...ids: string[]) => ids.reduce((now, id) => land(press(now, id)), playing);

test("押すと、設定した見せ方と時間で、移動先へ移る。即時は、時間を 0 秒にする", () => {
  const seen = (id: string) => [press(list, id).layers, motionIn(press(list, id))];
  assert.deepEqual(["fade", "slide", "instant", "soon"].map(seen), [
    [["detail"], { way: "replace", effect: "fade", seconds: 0.2 }],
    [["detail"], { way: "replace", effect: "slide", seconds: 1 }],
    [["detail"], { way: "replace", effect: "instant", seconds: 0 }],
    [["detail"], { way: "replace", effect: "fade", seconds: 0 }],
  ]);
});

test("動作のない所と、押した所と離した所の動作が違うときは、画面を替えない", () => {
  const stays = (down: string | undefined, up = down) => assert.deepEqual(press(list, down, up), pressed(list, down), `${down} から ${up}`);
  stays(undefined);
  stays("fade", "back");
  assert.deepEqual(released(pressed(list, "fade"), undefined), pressed(list, "fade"));
  assert.equal(released(list, "fade"), list);
});

test("上に重ねて開くと、いまの画面の上に重ねる。重ねた画面の上にも重ねられる。閉じると、一番手前の 1 枚だけを閉じる", () => {
  const opening = press(list, "open");
  assert.deepEqual([opening.layers, opening.phase], [["list", "detail"], { is: "waiting", motion: { way: "open", effect: "fade", seconds: 0.2 } }]);
  assert.equal(drew(opening, 0, "list"), opening, "後ろを描いても、始めない");
  assert.deepEqual([drew(opening, 1, "detail").phase.is, land(opening).phase, land(opening).layers], ["moving", { is: "ready" }, ["list", "detail"]]);
  const both = go(list, "open", "over");
  assert.deepEqual(both.layers, ["list", "detail", "other"]);
  const closing = press(both, "close");
  assert.deepEqual([closing.layers, closing.phase], [both.layers, { is: "moving", motion: { way: "close", effect: "fade", seconds: 0.2 } }], "着くまで残し、描くのを待たない");
  assert.deepEqual([motionIn(press(both, "leave")), land(closing).layers, go(both, "close", "leave").layers], [{ way: "close", effect: "instant", seconds: 0 }, ["list", "detail"], ["list"]]);
});

test("重ねた画面がないときに閉じる動作と、もう出ている画面を重ねて開く動作では、何も起きない", () => {
  const [open, both] = [go(list, "open"), go(list, "open", "over")];
  for (const [now, id] of [[list, "close"], [list, "below"], [open, "open"], [open, "below"], [both, "open"], [both, "below"], [both, "over"]] as const) assert.deepEqual(press(now, id), pressed(now, id), `${now.layers} で ${id}`);
});

test("重ねた画面から「画面へ移動」すると、重ねた画面をすべて閉じて移る", () => {
  for (const id of ["fade", "back"]) assert.deepEqual([press(go(list, "open", "over"), id).layers, motionIn(press(go(list, "open", "over"), id))!.way], [[(buttons as { [id: string]: Click })[id]!.frame], "replace"]);
});

test("動いている間に押し始めたら、着いてから離しても、何も起きない。着いたら、すぐにまた押せる", () => {
  const moving = press(list, "fade");
  assert.equal(press(moving, "back"), moving);
  const there = land(pressed(moving, "back"));
  assert.deepEqual([there.phase, released(there, "back").layers], [{ is: "ready" }, ["detail"]]);
  assert.deepEqual(press(there, "back").layers, ["list"]);
  assert.equal(arrived(moving, { way: "replace", effect: "fade", seconds: 0.2 }), moving, "やめた動きの終わりは、いまの動きを終わらせない");
});

test("始めるときと移るときは、画面を画像まで描けるのを待つ。始めの画面を描くまでは、押せない。「最初から」と「読み込む」では待たない", () => {
  const starting = begun(design, "list");
  assert.deepEqual([isWaiting(starting), isWaiting(list), motionIn(press(starting, "fade"))], [true, false, undefined]);
  const moving = press(list, "fade");
  assert.deepEqual([moving, drew(moving, 0, "list"), drew(moving, 0, "detail"), waited(moving)].map(isWaiting), [true, true, false, false]);
  assert.deepEqual([restarted(moving), reloaded(moving, design, "list"), land(moving)].map(isWaiting), [false, false, false]);
  assert.deepEqual([restarted(starting), reloaded(starting, design, "list")].map(isWaiting), [true, true], "まだ描いていない");
  assert.equal(drew(list, 0, "list"), list, "描くたびに、画面を作り直さない");
});

test("重ねて出していた画面へ移るときも、移動先を出す面が描けるのを待つ。閉じる面が、同じ画面を描けたと知らせても、始めない", () => {
  const both = go(list, "open", "over");
  const [between, behind] = [press(both, "fade"), press(both, "back")];
  assert.equal(drew(between, 1, "detail"), between);
  assert.deepEqual([drew(between, 0, "detail"), drew(behind, 0, "list")].map(({ phase }) => phase.is), ["moving", "moving"]);
});

test("画像を描けなくても、1 秒で待つのをやめる。先に描けたら、起こさない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const seen: string[] = [];
  whenSlow(() => seen.push("遅い"));
  whenSlow(() => seen.push("描けた"))();
  t.mock.timers.tick(999);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(1);
  assert.deepEqual(seen, ["遅い"]);
});

test("「最初から」は、動きをやめて始めた画面に戻し、スクロール位置を先頭に戻す。版は変えない", () => {
  const moving = { ...press(list, "fade"), scrolled: { list: { list: 30 } } };
  assert.deepEqual(restarted(moving), list);
  assert.equal(restarted(moving).design, design);
  const both = go(list, "open", "over");
  assert.deepEqual([both, press(both, "close"), press(go(list, "open"), "over")].map(restarted), [list, list, list], "重ねた画面も閉じる");
});

test("読み込むと、見ていた画面とスクロール位置を残し、動きをやめる。画面がなければ始めた画面、それもなければ最初の画面に替える", () => {
  const scrolled = { list: { list: 30 }, detail: { detail: 8 } };
  const moving = { ...press(list, "fade"), scrolled };
  const left = (elements: object) => {
    const { design: now, start, layers, scrolled, phase } = reloaded(moving, having(elements), "other");
    assert.deepEqual([now, phase], [having(elements), { is: "ready" }]);
    return { start, layers, scrolled };
  };
  assert.deepEqual(left({ list: frame, detail: frame, other: frame }), { start: "list", layers: ["detail"], scrolled });
  assert.deepEqual(left({ list: frame, other: frame }), { start: "list", layers: ["list"], scrolled });
  assert.deepEqual(left({ detail: frame, other: frame }), { start: "other", layers: ["detail"], scrolled });
  assert.deepEqual(left({ list: {}, detail: {}, other: frame }), { start: "other", layers: ["other"], scrolled });
});

test("読み込むと、重ねた画面を残す。なくなった画面は、その上に重ねた画面と一緒に閉じる。閉じる途中なら閉じ、開く途中なら開く", () => {
  const both = go(list, "open", "over");
  const left = (elements: object, playing = both) => reloaded(playing, having(elements), "third").layers;
  const all = { list: frame, detail: frame, other: frame, third: frame };
  assert.deepEqual([left(all), left(all, press(both, "close")), left(all, press(go(list, "open"), "over"))], [["list", "detail", "other"], ["list", "detail"], ["list", "detail", "other"]]);
  assert.deepEqual([left({ ...all, other: {} }), left({ ...all, detail: {} }), left({ ...all, list: {} })], [["list", "detail"], ["list"], ["third"]]);
});

test("読み込んだ版で、スクロールの向きが変わったフレームは、先頭に戻す", () => {
  const scrolls = (list: string | null, row: string) => having({ list: { frame: { mode: "", scroll: list } }, row: { frame: { mode: "", scroll: row } } });
  const rolled = { ...begun(scrolls("vertical", "horizontal"), "list"), scrolled: { list: { list: 30, row: 5 } } };
  assert.deepEqual([scrolls("horizontal", "horizontal"), scrolls(null, "horizontal"), scrolls("vertical", "vertical")].map((now) => reloaded(rolled, now, "list").scrolled.list), [{ row: 5 }, { row: 5 }, { list: 30 }]);
});

const scrollers: { [direction in Direction]: Scroller[] } = { vertical: [{ id: "inner", room: 50 }, { id: "outer", room: 100 }], horizontal: [{ id: "row", room: 40 }] };

function turned(events: [after: number, deltaX: number, deltaY: number][], from: Playing = list, zoom = 1, frames = scrollers) {
  let now = 0;
  return events.reduce((playing, [after, deltaX, deltaY]) => wheeled(playing, { timeStamp: (now += after), deltaX, deltaY }, zoom, (direction) => frames[direction]), from).scrolled[frontOf(from)] ?? {};
}

const lit = (id: string, elements: object) => [id, () => having({ list: frame, detail: frame, ...elements }).document] as const;
const hoverable = having(design.document.elements!, new Map([lit("one", { one: { click: buttons.fade }, "one/row": { click: buttons.slide } }), lit("two", { two: { click: buttons.back } })]));
const page = drew(begun(hoverable, "list"), 0, "list");
const point = (playing: Playing, over?: string, plain: string | null | undefined = over) => hovers(playing, over, () => plain ?? undefined);
const hoveredIn = ({ phase }: Playing) => (phase.is === "ready" ? phase.hovered?.id : phase.is);

test("ポインターの下の部品だけを替え、離れると元に戻す。替えた後の形の上にいるか、ふだんの形の上にいる間は、替えたままにする", () => {
  const one = point(page, "one");
  assert.deepEqual([hoveredIn(one), documentNow(one).elements!.one, documentNow(page)], ["one", { click: buttons.fade }, hoverable.document]);
  assert.deepEqual([hoveredIn(point(one, undefined)), documentNow(point(one, undefined))], [undefined, hoverable.document], "離れた");
  assert.deepEqual([hoveredIn(point(one, "two")), hoveredIn(point(one, "two", null))], ["two", undefined], "替えた後の形の下にあっただけの部品は、替えない");
  assert.equal(point(one, "one", null), one, "替えた後の形の上");
  assert.equal(point(one, undefined, "one"), one, "縮んだ後の、ふだんの形の上");
  assert.equal(point(one, "two", "one"), one, "ずれた後の、ふだんの形の上");
  assert.equal(point(page, undefined), page);
  assert.equal(hoveredIn(point(page, "gone")), undefined, "読み込んでなくなった部品");
});

test("始めの画面を描くまで、移動先を待つ間、動いている間は、ポインターの下の部品を替えない。押すと、替えた部品を元に戻して動かし、着いたら、また替えられる", () => {
  const one = point(page, "one");
  const waiting = press(one, "one");
  assert.deepEqual([begun(hoverable, "list"), waiting, drew(waiting, 0, "detail"), press(go(page, "open"), "close")].map((now) => [point(now, "two") === now, documentNow(now) === hoverable.document]), Array(4).fill([true, true]));
  assert.deepEqual([hoveredIn(land(waiting)), hoveredIn(point(land(waiting), "two"))], [undefined, "two"]);
  assert.deepEqual([restarted(one), reloaded(one, hoverable, "list")].map(hoveredIn), [undefined, undefined], "版か画面が替わったら、選び直す");
});

test("ポインターを重ねている間は、替えた後の見た目の動作を使う。押している間に替わっても、押し始めを忘れない", () => {
  const one = point(page, "one");
  assert.deepEqual([press(one, "one/row"), press(point(page, "two"), "two")].map((now) => [now.layers, motionIn(now)!.effect]), [[["detail"], "slide"], [["list"], "fade"]]);
  assert.deepEqual(press(page, "one/row"), pressed(page, "one/row"), "替わる前にはない");
  assert.deepEqual(released(point(pressed(one, "one"), undefined), undefined).layers, ["list"]);
  assert.deepEqual(motionIn(released(point(pressed(page, "one"), "one"), "one"))!.effect, "fade");
});

test("用意が済むまで何も替えない。用意の間に読み込み直すか終わったら、前の用意は、済んでも失敗しても使わない", async () => {
  const seen: string[] = [];
  const asked = () => {
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    return { leave: unlessReplaced(promise, (value) => seen.push(value), () => seen.push("失敗")), resolve, reject };
  };
  const [done, broken, last, failing] = [asked(), asked(), asked(), asked()];
  done.leave();
  broken.leave();
  await Promise.resolve();
  assert.deepEqual(seen, []);
  last.resolve("最後の版");
  done.resolve("前の版");
  broken.reject();
  failing.reject();
  await new Promise(setImmediate);
  assert.deepEqual(seen, ["最後の版", "失敗"]);
});

test("ホイールは、縦と横のうち大きいほうにだけ送る。画面を縮めて出していれば、その分だけ多く送る", () => {
  assert.deepEqual([turned([[0, 3, 10]]), turned([[0, -4, 10], [300, 10, 9]]), turned([[0, 0, 10]], list, 0.5)], [{ inner: 10 }, { inner: 10, row: 10 }, { inner: 20 }]);
});

test("端で止まる。戻すときは、止まった所から戻る", () => {
  assert.deepEqual([turned([[0, 0, 70], [10, 0, -20]]), turned([[0, 0, 20], [10, 0, -70]])], [{ inner: 30 }, { inner: 0 }]);
  assert.deepEqual(turned([[0, 0, -20]], { ...list, scrolled: { list: { inner: 500 } } }), { inner: 30 });
});

test("続けて届く間は、端に着いても始めのフレームを替えず、指が横にずれて戻っても同じフレームを送る。間が 200 ミリ秒を超えたら、次に手前のフレームを送る", () => {
  assert.deepEqual(turned([[0, 0, 60], [200, 0, 60], [200, 9, 0], [200, 0, 10]]), { inner: 50, row: 9 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60]]), { inner: 50, outer: 60 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60], [10, 0, -20]]), { inner: 50, outer: 40 });
  assert.deepEqual([turned([[0, 0, -5]]), turned([[0, 0, 5]], list, 1, { vertical: [], horizontal: [] })], [{}, {}], "送れるフレームがない");
});

const roll = (playing: Playing, timeStamp: number) => wheeled(playing, { timeStamp, deltaX: 0, deltaY: 10 }, 1, () => [{ id: frontOf(playing), room: 100 }]);

test("動いている間と、前の画面から続く送りでは、スクロールしない。間が空いたら、次の画面を送る", () => {
  const moving = press(roll(list, 0), "fade");
  const during = roll(moving, 100);
  assert.deepEqual(during.scrolled, { list: { list: 10 } });
  const there = land(during);
  const still = roll(there, 250);
  assert.deepEqual([still.scrolled, roll(still, 451).scrolled], [{ list: { list: 10 } }, { list: { list: 10 }, detail: { detail: 10 } }]);
  assert.deepEqual(roll(press(roll(list, 0), "back"), 100).scrolled, { list: { list: 10 } }, "同じ画面へ動いている間");
  const started = roll(press(list, "back"), 0);
  assert.deepEqual(roll(land(started), 100).scrolled, {}, "動いている間に始めた送りも、着いた画面に効かせない");
});

test("送っている途中で下の部品が替わっても、続けて送る", () => {
  const rolled = ["one", "two", undefined].reduce((now, over, turn) => roll(point(now, over), (turn + 1) * 100), roll(page, 0));
  assert.deepEqual([rolled.scrolled, hoveredIn(rolled)], [{ list: { list: 40 } }, undefined]);
});

test("重ねた画面を開いている間は、重ねた画面だけを送る。後ろは、開く前の位置のままで、続きの送りも効かない。開き直しても、重ねた画面の位置を残す", () => {
  const open = land(roll(press(roll(list, 0), "open"), 100));
  const rolled = roll(roll(open, 200), 401);
  assert.deepEqual([open.scrolled, rolled.scrolled], [{ list: { list: 10 } }, { list: { list: 10 }, detail: { detail: 10 } }]);
  const closed = land(roll(press(rolled, "close"), 500));
  assert.deepEqual([closed.scrolled, roll(closed, 600).scrolled, go(closed, "open").scrolled], [rolled.scrolled, rolled.scrolled, rolled.scrolled]);
  assert.deepEqual(roll(closed, 701).scrolled, { list: { list: 20 }, detail: { detail: 10 } });
});

test("重ねた画面が、後ろの画面の中のフレームでも、そこで送った分で、後ろの絵を変えない", () => {
  const open = go({ ...list, scrolled: { list: { detail: 5 } } }, "open");
  assert.deepEqual(wheeled(open, { timeStamp: 0, deltaX: 0, deltaY: 10 }, 1, () => [{ id: "detail", room: 100 }]).scrolled, { list: { detail: 5 }, detail: { detail: 10 } });
});

test("送っている途中で「最初から」を押したら、間が空くまで、続きの送りを効かせない", () => {
  const again = restarted(roll(list, 0));
  const still = roll(again, 100);
  assert.deepEqual([still.scrolled, roll(still, 300).scrolled, roll(still, 301).scrolled], [{}, {}, { list: { list: 10 } }]);
});

test("ほかの画面へ行って戻っても、フレームごとのスクロール位置を残す", () => {
  const rolled = { ...list, scrolled: { list: { list: 30, row: 5 } } };
  assert.deepEqual(press(land(press(rolled, "instant")), "back").scrolled, { list: { list: 30, row: 5 } });
});

test("フェードは、前の画面を消しながら次の画面を出す。スライドは、次の画面が右から入り、前の画面を左へ押し出す。閉じるときは、逆に動かす。どれも、設定した時間で、始めと終わりをゆっくりにする", () => {
  const timing = (duration: number, direction = "normal") => ({ duration, easing: "ease-in-out", fill: "both", direction });
  const shade = [{ opacity: 0 }, { opacity: 1 }];
  const fading = { old: [{ opacity: 1 }, { opacity: 0 }], next: [{ opacity: 0 }, { opacity: 1 }], shade };
  const sliding = { old: [{ transform: "none" }, { transform: "translateX(-100%)" }], next: [{ transform: "translateX(100%)" }, { transform: "none" }], shade };
  for (const [way, direction] of [["replace", "normal"], ["open", "normal"], ["close", "reverse"]] as const) {
    assert.deepEqual(motionOf({ way, effect: "fade", seconds: 0.2 }), { ...fading, timing: timing(200, direction) });
    assert.deepEqual(motionOf({ way, effect: "slide", seconds: 1 }), { ...sliding, timing: timing(1000, direction) });
  }
});
