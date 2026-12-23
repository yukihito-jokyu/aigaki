import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as settled } from "node:timers/promises";
import type { Change, Latest, Source } from "./follow.ts";
import { follow } from "./follow.ts";

const listeners = new Set<(change: Change) => void>();
const deliver = (change: Change) => [...listeners].forEach((listener) => listener(change));

type File = { id: string; name: string; revision: number };

function openFile({ changesDuringFirstLoad = false } = {}) {
  const server = { id: "a", name: "0 番の内容", revision: 0 };
  const waiting: { resolve: (file: File) => void; reject: (error: Error) => void }[] = [];
  const shown: Latest<File>[] = [];
  const commit = () => {
    server.revision += 1;
    server.name = `${server.revision} 番の内容`;
  };
  let changesOnLoad = changesDuringFirstLoad;
  const source: Source<File> = {
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    load: () => {
      if (changesOnLoad) {
        changesOnLoad = false;
        commit();
        deliver({ fileId: "a", revision: server.revision });
      }
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    revisionOf: (file, fileId) => (fileId === file.id ? file.revision : undefined),
  };
  const next = () => {
    const request = waiting.shift();
    assert.ok(request, "応答を待っている取得がない");
    return request;
  };
  listeners.clear();
  const close = follow(source, (latest) => shown.push(latest));

  return {
    close,
    commit,
    read: () => ({ ...server }),
    requests: () => waiting.length,
    respond: async (file: File = { ...server }) => {
      next().resolve(file);
      await settled();
    },
    fail: async () => {
      next().reject(new Error("失敗"));
      await settled();
    },
    shown,
    latest: () => shown.at(-1),
  };
}

const ready = (revision: number) => ({
  status: "ready",
  value: { id: "a", name: `${revision} 番の内容`, revision },
});

test("通知を 1 件落としても、次の通知で最新に戻る", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();
  file.commit();
  assert.deepEqual(file.latest(), ready(0));

  file.commit();
  deliver({ fileId: "a", revision: 2 });
  await file.respond();

  assert.deepEqual(file.latest(), ready(2));
});

test("順番が入れ替わった通知と重複した通知では、取り直さず、古い内容に戻らない", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();
  file.commit();
  file.commit();
  deliver({ fileId: "a", revision: 2 });
  await file.respond();

  deliver({ fileId: "a", revision: 1 });
  deliver({ fileId: "a", revision: 2 });

  assert.equal(file.requests(), 0);
  assert.deepEqual(file.latest(), ready(2));
});

test("最初の取得を始めた時点の変更が応答に含まれなければ、もう一度取り直す", async (t) => {
  const file = openFile({ changesDuringFirstLoad: true });
  t.after(file.close);
  await file.respond({ id: "a", name: "0 番の内容", revision: 0 });

  assert.equal(file.requests(), 1);
  await file.respond();
  assert.deepEqual(file.latest(), ready(1));
});

test("取り直し中に何件届いても取得は 1 件ずつで、最後は最新になる", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();
  file.commit();
  deliver({ fileId: "a", revision: 1 });
  const first = file.read();
  file.commit();
  deliver({ fileId: "a", revision: 2 });
  file.commit();
  deliver({ fileId: "a", revision: 3 });
  deliver({ fileId: "b", revision: 9 });
  assert.equal(file.requests(), 1);

  await file.respond(first);
  assert.equal(file.requests(), 1);
  await file.respond();

  assert.equal(file.requests(), 0);
  assert.deepEqual(file.latest(), ready(3));
});

test("取り直し中に届いた変更が応答に含まれていれば、取り直さない", async (t) => {
  const file = openFile();
  t.after(file.close);
  file.commit();
  deliver({ fileId: "a", revision: 1 });
  await file.respond();

  assert.equal(file.requests(), 0);
  assert.deepEqual(file.latest(), ready(1));
});

test("別のファイルの通知では取り直さない", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();

  deliver({ fileId: "b", revision: 9 });

  assert.equal(file.requests(), 0);
});

test("取り直しに失敗すると内容を残して失敗を伝え、次の通知で最新に戻る", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();
  file.commit();
  deliver({ fileId: "a", revision: 1 });
  await file.fail();

  const failed = file.latest();
  assert.equal(failed?.status, "failed");
  assert.deepEqual(failed.value, ready(0).value);

  file.commit();
  deliver({ fileId: "a", revision: 2 });
  await file.respond();
  assert.deepEqual(file.latest(), ready(2));
});

test("最初の取得に失敗しても、もう一度読み込むと表示できる", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.fail();

  const failed = file.latest();
  assert.equal(failed?.status, "failed");
  assert.equal(failed.value, undefined);
  failed.retry();
  failed.retry();
  assert.equal(file.requests(), 1);
  await file.respond();

  assert.deepEqual(file.latest(), ready(0));
});

test("最初の取得に失敗しても、次の通知で表示できる", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.fail();

  file.commit();
  deliver({ fileId: "a", revision: 1 });
  await file.respond();

  assert.deepEqual(file.latest(), ready(1));
});

test("取り直し中に通知が届いて失敗が続いたら、もう一度だけ取り直して止まる", async (t) => {
  const file = openFile();
  t.after(file.close);
  await file.respond();
  file.commit();
  deliver({ fileId: "a", revision: 1 });
  file.commit();
  deliver({ fileId: "a", revision: 2 });

  await file.fail();
  assert.equal(file.requests(), 1);
  await file.fail();

  assert.equal(file.requests(), 0);
  assert.equal(file.latest()?.status, "failed");
});

test("閉じた後にもう一度読み込もうとしても、取得しない", async () => {
  const file = openFile();
  await file.fail();
  const failed = file.latest();
  assert.equal(failed?.status, "failed");
  file.close();

  failed.retry();

  assert.equal(file.requests(), 0);
});

test("閉じると購読が解除され、届いた応答、失敗、通知で画面が動かない", async () => {
  for (const finish of ["respond", "fail"] as const) {
    const file = openFile();
    assert.equal(listeners.size, 1);
    file.close();
    assert.equal(listeners.size, 0);
    await file[finish]();
    deliver({ fileId: "a", revision: 5 });

    assert.deepEqual(file.shown, []);
    assert.equal(file.requests(), 0);
  }
});
