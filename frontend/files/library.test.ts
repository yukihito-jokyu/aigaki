import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteFailure, deletion, destinations, importFailure, opened, openFailure, savedLabel, selectedAfterDeleting, toggled } from "./library.ts";

const folder = (id: string) => ({ id, name: id });
const file = (folder: string) => ({ id: "file", name: "商品画面", folder, revision: 0, savedAt: 0 });

test("移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする", () => {
  const library = {
    projects: [
      { id: "empty", name: "空", folders: null },
      { id: "shop", name: "オンラインストア", folders: [folder("商品"), folder("季節"), folder("会員登録")] },
      { id: "personal", name: "個人サイト", folders: [folder("トップ")] },
    ],
    files: null,
  };

  assert.deepEqual(destinations(library, file("季節")).map(({ id }) => id), ["商品", "会員登録"]);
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

test("選んでいたフォルダを削除したら、同じプロジェクトのすぐ上を選び、なければすぐ下、ほかになければ画面の先頭に任せる", () => {
  const shop = { id: "shop", name: "オンラインストア", folders: [folder("商品"), folder("季節"), folder("会員登録")] };

  assert.equal(selectedAfterDeleting(shop, "会員登録"), "季節");
  assert.equal(selectedAfterDeleting(shop, "季節"), "商品");
  assert.equal(selectedAfterDeleting(shop, "商品"), "季節");
  assert.equal(selectedAfterDeleting({ ...shop, folders: [folder("商品")] }, "商品"), undefined);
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

test("削除の前に、名前と、ゴミ箱に移すのか元に戻せないのかを書いて確かめる", () => {
  assert.deepEqual(deletion("ファイル", "特集"), { title: "「特集」を削除しますか？", text: "Macのゴミ箱に移します。", action: "ファイルを削除" });
  assert.deepEqual(deletion("フォルダ", "商品"), {
    title: "「商品」を削除しますか？",
    text: "空のフォルダだけを削除できます。削除すると元に戻せません。",
    action: "フォルダを削除",
  });
  assert.deepEqual(deletion("プロジェクト", "個人サイト"), {
    title: "「個人サイト」を削除しますか？",
    text: "フォルダのないプロジェクトだけを削除できます。削除すると元に戻せません。",
    action: "プロジェクトを削除",
  });
  assert.deepEqual(deletion("ページ", "ページ2"), {
    title: "「ページ2」を削除しますか？",
    text: "中の要素も消えます。⌘Zで元に戻せます。",
    action: "ページを削除",
  });
  assert.deepEqual(deletion("変数", "使わない赤"), { title: "「使わない赤」を削除しますか？", text: "⌘Zで元に戻せます。", action: "変数を削除" });
});

test("削除できない理由を、空でないとき、ゴミ箱に移せないときに分けて書き、保存できないときは保存失敗の画面に任せる", () => {
  assert.equal(deleteFailure("フォルダ", failure("notEmpty")), "中にファイルがあります。ファイルを移すか削除してから、もう一度試してください。");
  assert.equal(deleteFailure("プロジェクト", failure("notEmpty")), "中にフォルダがあります。フォルダを削除してから、もう一度試してください。");
  assert.equal(deleteFailure("ファイル", failure("permission")), "保存先を使う権限がありません。");
  assert.equal(deleteFailure("ファイル", failure("space")), "Macの空き容量が足りません。");
  assert.equal(deleteFailure("ファイル", failure("unknown")), "原因を特定できませんでした。");
  assert.equal(deleteFailure("ファイル", failure("unsaved")), undefined);
});
