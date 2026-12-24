import assert from "node:assert/strict";
import { test } from "node:test";
import { switching } from "./switching.ts";

const setUp = (failing: "closeOthers" | "openFile" | "recover" | "" = "") => {
  const calls: string[] = [];
  const answer = (name: string, id: string) => async (...args: string[]) => {
    calls.push([name, ...args].join(" "));
    await new Promise(setImmediate);
    if (name === failing) throw new Error(name);
    return id;
  };
  const files = {
    openFile: answer("openFile", ""),
    closeOthers: answer("closeOthers", ""),
    createFile: answer("createFile", "new"),
    saveAs: answer("saveAs", "copy"),
    recover: answer("recover", "restored"),
  };
  return { calls, ...switching(files, (id) => calls.push(`show ${id}`)) };
};

test("選んだファイルを開き、前のファイルを閉じてから、編集画面に移る", async () => {
  const { calls, open } = setUp();
  await open("a");

  assert.deepEqual(calls, ["openFile a", "closeOthers a", "show a"]);
});

test("前のファイルを保存できなければ、編集画面に移らない", async () => {
  const { calls, open } = setUp("closeOthers");
  await open("a");

  assert.deepEqual(calls, ["openFile a", "closeOthers a"]);
});

test("別名で保存したら、ほかのファイルを保存できなくても、新しいファイルの編集画面に移る", async () => {
  const { calls, saveAs } = setUp("closeOthers");
  await saveAs("a", "a コピー");

  assert.deepEqual(calls, ["saveAs a a コピー", "closeOthers copy", "show copy"]);
});

test("復元したら、新しいファイルの編集画面に移る", async () => {
  const { calls, recover } = setUp();
  await recover("copy");

  assert.deepEqual(calls, ["recover copy", "openFile restored", "closeOthers restored", "show restored"]);
});

test("復元できなければ、失敗を返し、何も開かない", async () => {
  const { calls, recover } = setUp("recover");
  await assert.rejects(recover("copy"));

  assert.deepEqual(calls, ["recover copy"]);
});

test("ファイルを作るか開く間は、次の操作を受け付けない", async () => {
  const { calls, create, open } = setUp();
  await Promise.all([create("folder", "無題"), create("folder", "無題"), open("a")]);
  assert.deepEqual(calls, ["createFile folder 無題", "openFile new", "closeOthers new", "show new"]);

  calls.length = 0;
  await Promise.all([open("a"), create("folder", "無題")]);
  assert.deepEqual(calls, ["openFile a", "closeOthers a", "show a"]);
});

test("別名で保存する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない", async () => {
  const { calls, open, saveAs } = setUp();
  const copied = "saveAs c c コピー, closeOthers copy, show copy";
  await Promise.all([open("b"), saveAs("c", "c コピー")]);
  assert.equal(calls.join(", "), `openFile b, closeOthers b, show b, ${copied}`);

  calls.length = 0;
  await Promise.all([saveAs("c", "c コピー"), open("b")]);
  assert.equal(calls.join(", "), copied);
});

test("復元する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない", async () => {
  const { calls, open, recover } = setUp();
  const restored = "recover copy, openFile restored, closeOthers restored, show restored";
  await Promise.all([open("b"), recover("copy")]);
  assert.equal(calls.join(", "), `openFile b, closeOthers b, show b, ${restored}`);

  calls.length = 0;
  await Promise.all([recover("copy"), open("b")]);
  assert.equal(calls.join(", "), restored);
});

test("ファイルを開けなければ、失敗を返し、次の操作を受け付ける", async () => {
  const { calls, open } = setUp("openFile");
  await assert.rejects(open("a"));
  await assert.rejects(open("b"));

  assert.deepEqual(calls, ["openFile a", "openFile b"]);
});
