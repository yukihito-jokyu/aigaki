import assert from "node:assert/strict";
import { test } from "node:test";
import { answering, canOpen, closeList, countOf, foundRow, LOADING, matchingIn, opening, type Option, pick, rowOf, shownOf, sought, startOf, steers } from "./choosing.ts";
import { MIXED } from "./values.ts";

const row = (name: string, disabled = false): Option => ({ value: name, name, disabled });
const rows = [row("読み込み中", true), row("Avenir"), row("Hei"), row("Heiti", true), row("Helvetica"), row("Hiragino Sans"), row("Hiragino Serif"), row("読み込み中", true)];

function opened(from: number, options = rows) {
  const answer = answering();
  let at = from;
  return (key: string, now = 0, held: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; repeat?: boolean } = {}) => {
    const done: string[] = [];
    const event = { key, timeStamp: now, metaKey: false, ctrlKey: false, altKey: false, repeat: false, ...held, preventDefault: () => done.push("標準の動きを止める"), stopPropagation: () => done.push("外に届けない") };
    answer(event, options, at, {
      close: () => done.push("閉じる"),
      choose: () => done.push("選ぶ"),
      move: (to) => {
        at = to;
      },
    });
    return { at, done };
  };
}

function typeFrom(from: number, ...keys: [key: string, now: number][]): (number | "選ぶ")[] {
  const press = opened(from);
  return keys.map(([key, now]) => {
    const { at, done } = press(key, now);
    return done.includes("選ぶ") ? "選ぶ" : at;
  });
}

const type = (...keys: [key: string, now: number][]) => typeFrom(1, ...keys);

test("開くと、いまの値の行から始め、混在と一覧にない値では、選べる最初の行から始める", () => {
  assert.equal(startOf(rows, "Helvetica"), 4);
  assert.equal(startOf(rows, MIXED), 1, "混在");
  assert.equal(startOf(rows, "Gone"), 1, "一覧にない");
});

test("行が入れ替わって焦点が外れたら、始める行に戻し、始める行がなければ閉じる", () => {
  assert.equal(rowOf(rows, "Helvetica", -1), 4);
  assert.equal(rowOf(rows, "Helvetica", 2), 2, "焦点が残っている");
  assert.equal(rowOf([], MIXED, -1), undefined, "行がなくなった");
});

test("欄に、いまの値の名前を出す", () => {
  assert.equal(shownOf([{ value: "HelveticaNeue-Bold", name: "Bold" }], "HelveticaNeue-Bold"), "Bold");
  assert.equal(shownOf(rows, MIXED), "-");
  assert.equal(shownOf(rows, "Gone"), undefined);
});

test("選べる値が 1 つもない欄は、開けない", () => {
  assert.equal(canOpen(rows), true);
  assert.equal(canOpen([]), false);
  assert.equal(canOpen([row("読み込み中", true)]), false);
});

test("欄では、上下のキーで開き、押し続けた Enter と空白では開かない", () => {
  const pressed = (key: string, repeat = false) => {
    const done: string[] = [];
    opening({ key, repeat, preventDefault: () => done.push("標準の動きを止める") }, () => done.push("開く"));
    return done;
  };
  for (const key of ["ArrowDown", "ArrowUp"]) assert.deepEqual(pressed(key), ["標準の動きを止める", "開く"], key);
  for (const key of ["Enter", " "]) {
    assert.deepEqual(pressed(key), [], "1 回目は、押したときの標準の動きで開く");
    assert.deepEqual(pressed(key, true), ["標準の動きを止める"], "押し続け");
  }
  assert.deepEqual([pressed("Tab"), pressed("Tab", true)], [[], []]);
});

test("Escape と Tab では、選ばずに閉じる", () => {
  assert.deepEqual(opened(1)("Escape").done, ["外に届けない", "標準の動きを止める", "閉じる"]);
  assert.deepEqual(opened(1)("Tab").done, ["外に届けない", "閉じる"], "Tab は、次の欄へ移る標準の動きを残す");
});

test("一覧で打ったキーは外に届けず、⌘、control、option と一緒のキーは届ける", () => {
  for (const key of ["Backspace", "Delete", "ArrowDown", "Enter", "h"]) assert.deepEqual(opened(1)(key).done.slice(0, 2), ["外に届けない", "標準の動きを止める"], key);
  for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) assert.deepEqual(opened(1)("d", 0, held), { at: 1, done: [] }, JSON.stringify(held));
});

test("閉じると、焦点を欄に戻す", () => {
  const done: string[] = [];
  closeList({ hidePopover: () => done.push("閉じる") }, { focus: () => done.push("欄") });
  assert.deepEqual(done, ["閉じる", "欄"]);
});

test("行を選ぶと閉じて値を渡し、いまの値なら渡さず、選べない行では何もしない", () => {
  const picked = (option: Option, now: string | typeof MIXED) => {
    const done: string[] = [];
    pick(option, now, () => done.push("閉じる"), (value) => done.push(value));
    return done;
  };
  assert.deepEqual(picked(row("Hei"), "Avenir"), ["閉じる", "Hei"]);
  assert.deepEqual(picked(row("Hei"), MIXED), ["閉じる", "Hei"], "混在");
  assert.deepEqual(picked(row("-"), MIXED), ["閉じる", "-"], "混在のときに、「-」という名前の書体");
  assert.deepEqual(picked(row("Hei"), "Hei"), ["閉じる"], "いまの値");
  assert.deepEqual(picked(row("Gone", true), "Avenir"), [], "選べない行");
  assert.deepEqual(picked(row("Gone", true), "Gone"), ["閉じる"], "いまの値が、選べない行");
});

test("上下のキーは、選べる行だけを移り、端で止まる", () => {
  assert.deepEqual([1, 2, 4, 5, 6].flatMap((at) => typeFrom(at, ["ArrowDown", 0])), [2, 4, 5, 6, 6]);
  assert.deepEqual([1, 2, 4, 5, 6].flatMap((at) => typeFrom(at, ["ArrowUp", 0])), [1, 1, 2, 4, 5]);
});

test("Home と End は端の選べる行へ、PageUp と PageDown は 9 行先の選べる行へ移る", () => {
  assert.deepEqual([typeFrom(4, ["Home", 0]), typeFrom(4, ["End", 0])], [[1], [6]]);
  assert.deepEqual([typeFrom(4, ["PageUp", 0]), typeFrom(4, ["PageDown", 0])], [[1], [6]], "9 行ないときは端");
  const many = Array.from({ length: 30 }, (_, index) => row(`${index}`, index === 5));
  assert.deepEqual([opened(0, many)("PageDown").at, opened(29, many)("PageUp").at], [10, 20]);
});

test("続けて打った文字で始まる、選べる行に移る", () => {
  assert.deepEqual(type(["h", 0], ["e", 300], ["l", 600]), [2, 2, 4]);
  assert.deepEqual(type(["H", 0], ["I", 300]), [2, 5], "大文字");
  assert.deepEqual(type(["読", 0]), [1], "選べない行");
  assert.deepEqual(type(["h", 0], ["z", 300]), [2, 2], "合う行がない");
  assert.deepEqual(type(["s", 0]), [1], "途中にだけある文字");
});

test("1 秒空けると、打った文字を最初から数え直す", () => {
  assert.deepEqual(type(["h", 0], ["a", 999]), [2, 2]);
  assert.deepEqual(type(["h", 0], ["a", 1000]), [2, 1]);
  assert.deepEqual(type(["h", 100], ["i", 1000], ["a", 1900]), [2, 5, 5], "最後の文字から数える");
});

test("Enter と、文字の途中でない空白は、いまの行を選ぶ", () => {
  assert.deepEqual(type(["Enter", 0]), ["選ぶ"]);
  assert.deepEqual(type([" ", 0]), ["選ぶ"]);
  assert.deepEqual(type(["h", 0], ["Enter", 100]), [2, "選ぶ"]);
  assert.deepEqual(opened(1)("Enter", 0, { repeat: true }).done, ["外に届けない", "標準の動きを止める"], "開いたときの Enter の押し続け");
  assert.deepEqual(type(["h", 0], [" ", 1000]), [2, "選ぶ"]);
  assert.deepEqual(type(..."hiragino se".split("").map((key, index): [string, number] => [key, index * 100])).at(-1), 6, "名前の中の空白");
});

test("ほかのキーでは移らず、打っている途中の文字も変えない", () => {
  assert.deepEqual(type(["Backspace", 0], ["Shift", 0], ["F5", 0]), [1, 1, 1]);
  assert.deepEqual(type(["h", 0], ["Shift", 100], ["i", 200]), [2, 2, 5]);
});

test("打った文字を名前に含む行だけを、字の形の違いを気にせずに残す", () => {
  const families = ["Hiragino Sans", "Hiragino Mincho ProN", "ヒラギノ角ゴシック", "ヒラギノ明朝 ProN", "游明朝", "ＭＳ ゴシック", "ﾊﾟｯｹｰｼﾞ体", "か\u3099くふ体", "あゝ書体", "@Font (1.*)"];
  const cases: [why: string, typed: string, found: string[]][] = [
    ["名前の途中の文字", "明朝", ["ヒラギノ明朝 ProN", "游明朝"]],
    ["名前の先頭の文字", "游", ["游明朝"]],
    ["小文字で大文字", "mincho", ["Hiragino Mincho ProN"]],
    ["大文字で小文字", "SANS", ["Hiragino Sans"]],
    ["全角の英字で半角", "Ｐｒｏｎ", ["Hiragino Mincho ProN", "ヒラギノ明朝 ProN"]],
    ["半角の英字で全角", "ms", ["ＭＳ ゴシック"]],
    ["ひらがなでカタカナ", "ひらぎの", ["ヒラギノ角ゴシック", "ヒラギノ明朝 ProN"]],
    ["カタカナでひらがな", "ガクフ", ["か\u3099くふ体"]],
    ["半角のカタカナで全角", "ﾋﾗｷﾞﾉ", ["ヒラギノ角ゴシック", "ヒラギノ明朝 ProN"]],
    ["全角のカタカナで半角", "パッケージ", ["ﾊﾟｯｹｰｼﾞ体"]],
    ["1 字の濁点で、分かれた濁点", "がくふ", ["か\u3099くふ体"]],
    ["分かれた濁点で、1 字の濁点", "ヒラキ\u3099ノ", ["ヒラギノ角ゴシック", "ヒラギノ明朝 ProN"]],
    ["濁点のない字は、別の字", "ひらき", []],
    ["小さい字は、別の字", "ぱつけーじ", []],
    ["繰り返しの記号", "アヽ", ["あゝ書体"]],
    ["空白を打たない", "hiraginosans", ["Hiragino Sans"]],
    ["名前にない空白を打つ", "ヒラギノ 明朝", ["ヒラギノ明朝 ProN"]],
    ["全角の空白", "hiragino　sans", ["Hiragino Sans"]],
    ["前と後ろの空白", " 游明朝 ", ["游明朝"]],
    ["漢字の読みでは探さない", "みんちょう", []],
    ["順番が違う", "sans hiragino", []],
    ["記号は、打った字のまま探す", ".*", ["@Font (1.*)"]],
    ["当てはまらない", "zzz", []],
    ["打たない", "", families],
    ["空白だけ", " 　", families],
  ];
  const matching = matchingIn(families.map((name) => row(name)));
  for (const [why, typed, found] of cases) assert.deepEqual(matching(typed).map(({ name }) => name), found, why);
});

test("ほかの書体を読み込んでいる間は、打った文字に当てはまらなくても、読み込み中の行を残す", () => {
  const loading = { value: LOADING, name: "読み込み中", disabled: true };
  assert.deepEqual(matchingIn([row("Avenir"), loading])("明朝"), [loading]);
});

test("当てはまる数か、ないことを伝え、読み込み中は、まだ決まっていないことを伝える", () => {
  const loading = { value: LOADING, name: "読み込み中", disabled: true };
  assert.equal(countOf([row("Hei"), row("Heiti", true)], "書体", "hei"), "2件");
  assert.equal(countOf([], "書体", "zzz"), "当てはまる書体がありません");
  assert.equal(countOf([row("Hei")], "書体", " "), "", "打つ前");
  assert.equal(countOf([row("Hei"), loading], "書体", "hei"), "読み込み中");
  assert.equal(countOf([loading], "書体", "zzz"), "読み込み中", "いまはない");
});

test("変換の途中で当てはまる行がなくなったら、その前に探した文字のままにする", () => {
  const matching = matchingIn([row("ヒラギノ明朝")]);
  assert.equal(sought(matching, "ひらぎｎ", { typed: "ひら" }, true).typed, "ひら", "変換の途中");
  assert.equal(sought(matching, "ひらぎの", { typed: "ひら" }, true).typed, "ひらぎの", "変換の途中で、当てはまる");
  assert.equal(sought(matching, "ひらぎｎ", { typed: "ひら" }, false).typed, "ひらぎｎ", "確定した");
});

test("打つ前はいまの値の行、打った後は選べる最初の行から始め、キーで移った行は残っている間だけ保つ", () => {
  const found = [row("Heiti", true), row("Helvetica"), row("Hiragino Sans")];
  assert.equal(foundRow(found, "Hiragino Sans", { typed: "" }), 2, "打つ前");
  assert.equal(foundRow(found, "Hiragino Sans", { typed: "　" }), 2, "空白だけ");
  assert.equal(foundRow(found, MIXED, { typed: "" }), 1, "混在");
  assert.equal(foundRow(found, "Hiragino Sans", { typed: "h" }), 1, "打った後");
  assert.equal(foundRow(found, "Helvetica", { typed: "h", moved: "Hiragino Sans" }), 2, "キーで移った行");
  assert.equal(foundRow(found, "Hiragino Sans", { typed: "h", moved: "Avenir" }), 1, "キーで移った行がなくなった");
  assert.equal(foundRow([row("Heiti", true)], "Avenir", { typed: "h" }), -1, "選べる行がない");
  assert.equal(foundRow([], "Avenir", { typed: "z" }), -1, "行がない");
});

test("キーで移った後に打つと、選べる最初の行から始め直す", () => {
  const matching = matchingIn([row("Heiti"), row("Helvetica"), row("Hiragino Sans")]);
  const after = sought(matching, "he", { typed: "h", moved: "Helvetica" }, false);
  assert.equal(foundRow(matching(after.typed), "Avenir", after), 0);
});

test("打つ欄では、移る、選ぶ、閉じるキーだけを一覧に使い、変換の途中では使わない", () => {
  const ours = ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", "Enter", "Escape", "Tab"];
  const typed = ["h", " ", "あ", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "Process"];
  const used = (event: { isComposing: boolean; keyCode: number }) => [...ours, ...typed].filter((key) => steers({ key, ...event }));
  assert.deepEqual(used({ isComposing: false, keyCode: 0 }), ours);
  assert.deepEqual(used({ isComposing: true, keyCode: 13 }), [], "変換の途中");
  assert.deepEqual(used({ isComposing: false, keyCode: 229 }), [], "WebKit で、変換を確定するか、やめるキー");
});

test("当てはまる行がないときは、移るキーを押しても、移らず、選ばない", () => {
  for (const key of ["ArrowDown", "ArrowUp", "End", "Home"]) assert.deepEqual(opened(-1, [])(key), { at: -1, done: ["外に届けない", "標準の動きを止める"] }, key);
});
