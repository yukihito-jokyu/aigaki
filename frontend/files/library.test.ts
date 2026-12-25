import assert from "node:assert/strict";
import { test } from "node:test";
import { destinations, importFailure, opened, openFailure, savedLabel, toggled } from "./library.ts";

const folder = (id: string, depth = 0) => ({ id, name: id, depth });
const file = (folder: string) => ({ id: "file", name: "商品画面", folder, revision: 0, savedAt: 0 });

test("移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする", () => {
  const library = {
    projects: [
      { id: "empty", name: "空", folders: null },
      { id: "shop", name: "オンラインストア", folders: [folder("商品"), folder("中", 1), folder("会員登録")] },
      { id: "personal", name: "個人サイト", folders: [folder("トップ")] },
    ],
    files: null,
  };

  assert.deepEqual(destinations(library, file("中")).map(({ id }) => id), ["商品", "会員登録"]);
  assert.deepEqual(destinations(library, file("トップ")), []);
});

test("プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く", () => {
  const closed = toggled(["personal"], "shop");

  assert.deepEqual(closed, ["personal", "shop"]);
  assert.deepEqual(toggled(closed, "shop"), ["personal"]);
});

test("フォルダを足したプロジェクトだけを開き、開いていれば開いたままにする", () => {
  assert.deepEqual(opened(["shop", "personal"], "shop"), ["personal"]);
  assert.deepEqual(opened(["personal"], "shop"), ["personal"]);
});

test("更新日時は、今日なら時刻、昨日なら「昨日」、それより前なら日付で出す", () => {
  const now = new Date(2027, 0, 1, 15, 0);
  const label = (...at: [number, number, number, number, number]) => savedLabel(new Date(...at).getTime(), now);

  assert.equal(label(2027, 0, 1, 0, 5), "今日 0:05");
  assert.equal(label(2026, 11, 31, 23, 59), "昨日");
  assert.equal(label(2026, 11, 30, 23, 59), "2026年12月30日");
  assert.equal(savedLabel(new Date(2027, 2, 4, 9, 0).getTime(), new Date(2027, 2, 6, 9, 0)), "3月4日");
});

const failure = (cause: string) => new Error("", { cause });

test("開けない理由を、読む権限がないときと、そのほかに分けて書く", () => {
  assert.equal(openFailure(failure("permission")), "ファイルを読む権限がありません。");
  assert.equal(openFailure(failure("unknown")), "ファイルが壊れているか、対応していない形式です。");
});

test("確定した値がまだ届いていないために開けないときは、待てば開けることを書く", () => {
  assert.match(openFailure(failure("draft")), /変更を、まだファイルに入れています。.*もう一度試してください/);
});

test("取り込めない理由を、権限がないとき、空きがないとき、そのほかに分けて書く", () => {
  assert.equal(importFailure(failure("permission")), "ファイルを読む権限か、保存先を使う権限がありません。");
  assert.equal(importFailure(failure("space")), "Macの空き容量が足りません。");
  assert.equal(importFailure(failure("unknown")), "ファイルが壊れているか、対応していない形式です。");
});
