import assert from "node:assert/strict";
import { test } from "node:test";
import { editing } from "./editing.ts";

function file(at: number) {
  const accepted: string[] = [];
  let revision = at;
  const change = (name: string) => async (base: number) => {
    await new Promise(setImmediate);
    if (base !== revision) throw new Error(`${name}: ${base} ≠ ${revision}`);
    accepted.push(name);
    return ++revision;
  };
  return { accepted, change, changedElsewhere: () => ++revision };
}

test("続けて送った変更は、画面の更新を待たずに、順番どおりにすべて確定する", async () => {
  const { accepted, change } = file(5);
  const { shown, edit } = editing();
  shown(5);

  await Promise.all([edit(change("名前")), edit(change("幅")), edit(change("高さ"))]);

  assert.deepEqual(accepted, ["名前", "幅", "高さ"]);
});

test("取り消しなどで進んだ番号を表示した後は、その番号で変更する", async () => {
  const { accepted, change, changedElsewhere } = file(5);
  const { shown, edit } = editing();
  shown(5);
  await edit(change("前"));

  shown(changedElsewhere());
  shown(6);
  await edit(change("後"));

  assert.deepEqual(accepted, ["前", "後"]);
});

test("まだ表示していない変更があれば失敗を返し、表示した後の変更は受け付ける", async () => {
  const { accepted, change, changedElsewhere } = file(5);
  const { shown, edit } = editing();
  shown(5);
  const unseen = changedElsewhere();

  await assert.rejects(edit(change("古い内容への変更")));
  shown(unseen);
  await edit(change("新しい内容への変更"));

  assert.deepEqual(accepted, ["新しい内容への変更"]);
});
