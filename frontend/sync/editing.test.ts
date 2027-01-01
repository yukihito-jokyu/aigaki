import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type DraftState, editing as start, onLatest, onRefused, whenUnchanged } from "./editing.ts";

const editing = (report: (state: DraftState) => void = () => {}) => start(async (state) => report(state));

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

test("何も変わらなかった変更だけを知らせ、その後の変更は続けられる", async () => {
  const { accepted, change } = file(5);
  const { shown, edit } = editing();
  shown(5);
  const unchanged: string[] = [];

  await edit(whenUnchanged(change("複製した"), () => unchanged.push("複製した")));
  await edit(whenUnchanged(async (revision) => revision, () => unchanged.push("対象がなかった")));
  await edit(change("次"));

  assert.deepEqual(unchanged, ["対象がなかった"]);
  assert.deepEqual(accepted, ["複製した", "次"]);
});

const settled = () => new Promise((done) => setTimeout(done, 5));

test("続けて選んだ値は、確定したときに、最後の 1 つだけを送る", () => {
  const saved: string[] = [];
  const { confirm, hold } = editing().draft();
  for (const color of ["赤", "緑", "青"]) hold(() => void saved.push(color), () => {});
  assert.deepEqual(saved, []);
  confirm();
  confirm();
  assert.deepEqual(saved, ["青"]);
});

test("取り消しは、確定前の値を確定してから、続けて選んだ順に行う", async () => {
  const { accepted, change } = file(5);
  const { shown, step, draft, edit } = editing();
  shown(5);
  draft().hold(() => edit(change("色")), () => {});

  await Promise.all([step(change("取り消し")), step(change("2 回目の取り消し")), step(change("やり直し"))]);

  assert.deepEqual(accepted, ["色", "取り消し", "2 回目の取り消し", "やり直し"]);
});

test("どの変更も、確定前の値の後に送り、値が断られても送る。続く取り消しは、その後に送る", async () => {
  const { accepted, change } = file(5);
  const { shown, step, draft, edit } = editing();
  shown(5);
  const { hold } = draft();

  hold(() => edit(change("色")), () => {});
  await Promise.all([edit(change("ページの削除")), step(change("取り消し"))]);
  assert.deepEqual(accepted.splice(0), ["色", "ページの削除", "取り消し"]);

  hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});
  await edit(change("ページの追加"));
  assert.deepEqual(accepted, ["ページの追加"]);
});

test("2 つの欄に値を入れたら、どちらの欄から確定しても、入力した順に送る。値を入れていない欄を確定しても、ほかの欄の値は送らない", async () => {
  const { accepted, change } = file(5);
  const { shown, draft, edit } = editing();
  shown(5);
  const [first, second, empty] = [draft(), draft(), draft()];
  const saved: string[] = [];
  const save = (name: string) => () => (saved.push(name), edit(change(name)));

  for (const confirmed of [first, second]) {
    first.hold(save("幅"), () => {});
    second.hold(save("色"), () => {});
    empty.confirm();
    assert.deepEqual(saved, []);
    confirmed.confirm();
    await edit(change("複製"));
    assert.deepEqual([saved.splice(0).length, accepted.splice(0)], [2, ["幅", "色", "複製"]]);
  }
});

test("取り消しは、値の確定を待つ間に始めた変更より先に送る。値が断られて取り消さなくても、その変更は送る", async () => {
  const { accepted, change } = file(5);
  const { shown, step, draft, edit } = editing();
  shown(5);
  const { hold } = draft();

  hold(() => edit(change("色")), () => {});
  await Promise.all([step(change("取り消し")), edit(change("移動")), step(change("やり直し"))]);
  assert.deepEqual(accepted.splice(0), ["色", "取り消し", "移動", "やり直し"], "取り消しが、後から始めた変更に追い越された。直し方: sync/editing.ts の step は、確定の応答を待つ前に edit を呼び、待つのは edit に渡す処理の中にする");

  hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});
  const [undone] = await Promise.allSettled([step(change("取り消し")), edit(change("移動"))]);
  assert.deepEqual([undone.status, accepted], ["rejected", ["移動"]]);
});

test("編集の順番を通さずに送るか、値を送る処理が edit を呼ぶ前に待つと、型の検査で止まる", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "aigaki-hold-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const holding = (save: string) => `draft().hold(${save}, () => {});`;
  const accepted = [...["() => edit(send)", "() => onRefused(edit(send), () => {})", "() => undefined"].map(holding), 'edit((revision) => undo("a", revision).then(() => 0));', 'edit(onLatest(load, ({ revision }) => movePage("a", revision, "p", 1)));'];
  const wrong = [...["async () => { await null; return edit(send); }", "() => Promise.resolve().then(() => edit(send))"].map(holding), 'undo("a", 5);', 'movePage("a", 5, "p", 1);', 'onLatest(load, ({ revision }) => movePage("a", revision, "p", 1))(5);', "queuedLoad(load, 5);", '({} as FromQueue<(id: string, name: string, revision: number) => void>)("a", "名前", 5);'];
  const lines = [
    `import { editing, onLatest, onRefused, queuedLoad } from ${JSON.stringify(join(import.meta.dirname, "editing.ts"))};`,
    `import { type FromQueue, movePage, undo } from ${JSON.stringify(join(import.meta.dirname, "documents.ts"))};`,
    "const { draft, edit } = editing(async () => {}), send = async (revision: number) => revision, load = async () => ({ revision: 5 });",
    ...accepted,
    ...wrong,
  ];
  writeFileSync(join(folder, "hold.ts"), lines.join("\n"));
  const options = "--ignoreConfig --noEmit --strict --skipLibCheck --target es2022 --module esnext --moduleResolution bundler --allowImportingTsExtensions";
  const { stdout } = spawnSync(join(import.meta.dirname, "../node_modules/.bin/tsc"), [...options.split(" "), "hold.ts"], { cwd: folder, encoding: "utf8" });

  const refused = [...stdout.matchAll(/^hold\.ts\((\d+),/gm)].map(([, line]) => lines[Number(line) - 1]);
  assert.deepEqual(refused, wrong, stdout);
});

const EDITOR = "../editor/EditorScreen.tsx";

test("前の操作を追い越したことのある所は、順番を待つ処理を呼ぶ", () => {
  for (const [path, call, fix] of [
    [EDITOR, 'if (command === "saveAs") {\n        leave();\n        edits.confirm()', "別名で保存では、欄を離れ、edits.confirm で、確定前の値を送る"],
    [EDITOR, 'if (command === "confirm") void edits.settle()', "⌘Q では、欄を離れずに、edits.settle で、確定前の値がなくなるまで送る"],
    [EDITOR, 'if (command === "save" && (!covered || refused)) {\n        edits.save(() => saveFile(fileId))', "⌘S は、欄を離れずに、edits.save を通して、確定前の値が届いてから保存する"],
    [EDITOR, "whenLeaving(() => {\n        leave();\n        return edits.finish();", "編集画面を離れるときは、欄を離れ、edits.finish で、確定前の値を送る"],
    [EDITOR, "kept.arriving.reduce(withText, loaded.document)", "まだ届いていない文字を文書に重ねてから、描き、編集を始める"],
    [EDITOR, "const giveUp = () => setSelected(selectionBefore(copies, selected));", "複製できなかったときの選択は、selectionBefore で決める"],
    ["../editor/canvas/Canvas.tsx", "layered(settling, rects)", "仮の位置と大きさは、layered で、届く前のものに重ねる"],
    ["../editor/panels/Field.tsx", "draft={draft} read={readHex}", "16 進の欄は、四角と帯と同じ draft を使う"],
  ] as const)
    assert.ok(readFileSync(join(import.meta.dirname, path), "utf8").includes(call), `続けた操作が、前の操作を追い越す。直し方: ${path} で、${fix}`);
});

test("確定前の値が断られたら、その前の変更を取り消さない", async () => {
  const { accepted, change } = file(5);
  const { shown, step, draft, edit } = editing();
  shown(5);
  draft().hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});

  await assert.rejects(step(change("取り消し")));
  assert.deepEqual(accepted, []);
  await step(change("もう一度選んだ取り消し"));
  assert.deepEqual(accepted, ["もう一度選んだ取り消し"]);
});

test("確定は、すべての欄の値と、送っている途中の値が届くまで待つ", async () => {
  const { accepted, change } = file(5);
  const { shown, confirm, draft, edit } = editing();
  shown(5);
  const [name, width, color] = [draft(), draft(), draft()];
  name.hold(() => edit(change("名前")), () => {});
  name.confirm();
  width.hold(() => edit(change("幅")), () => {});
  color.hold(() => edit(change("色")), () => {});

  await confirm();

  assert.deepEqual(accepted, ["名前", "幅", "色"]);
});

test("画面を離れる前に、確定前の値も、送っているほかの変更も届くまで待ち、断られたら知らせる", async () => {
  const { accepted, change } = file(5);
  const { shown, finish, draft, edit } = editing();
  shown(5);
  const { hold } = draft();

  void edit(change("複製"));
  hold(() => edit(change("幅")), () => {});
  await finish();
  assert.deepEqual(accepted.splice(0), ["複製", "幅"]);

  hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});
  await assert.rejects(finish());
  await finish();
  edit(() => Promise.reject(new Error("ロック中"))).catch(() => {});
  await assert.rejects(finish());
});

test("画面を離れるのを待つ間に始めた入力と変更も、届くまで待ち、断られたら知らせる", async () => {
  const LEFT_BEHIND = "画面を離れるのを待つ間に始めた操作が、消えるか、断られても知らされない。直し方: sync/editing.ts の finish は、待つ間に始まった入力と変更がなくなるまで、くり返し待つ";
  const { accepted, change } = file(5);
  const { shown, finish, draft, edit } = editing();
  shown(5);
  const { hold } = draft();
  const lock = () => Promise.reject(new Error("ロック中"));
  const leaveWhile = (start: () => void) => {
    void edit(change("複製"));
    const left = finish();
    start();
    return left;
  };

  await leaveWhile(() => hold(() => edit(change("文字")), () => {}));
  assert.deepEqual(accepted.splice(0), ["複製", "文字"], LEFT_BEHIND);
  await assert.rejects(leaveWhile(() => hold(() => edit(lock), () => {})), `入力: ${LEFT_BEHIND}`);
  await assert.rejects(leaveWhile(() => void edit(lock).catch(() => {})), `変更: ${LEFT_BEHIND}`);
});

test("値を断られたら、離れるのが断られる前でも後でも、知らせを閉じるまで、ページを替えず、編集画面も離れない", async () => {
  const lock = () => Promise.reject(new Error("ロック中"));
  for (const way of ["turnPage", "finish"] as const) {
    const { change } = file(5);
    const { shown, draft, edit, noticing, ...ways } = editing();
    shown(5);
    const { hold, confirm } = draft();
    const refuse = () => onRefused(edit(lock), () => noticing(true));

    hold(refuse, () => {});
    await assert.rejects(ways[way](), `${way}: 断られる前`);
    noticing(false);

    hold(refuse, () => {});
    confirm();
    await settled();
    await assert.rejects(ways[way](), `${way}: 断られた後に離れると、打った文字が消える。直し方: sync/editing.ts の ${way} は、unlessNoticed を通す`);
    await assert.rejects(ways[way](), `${way}: もう一度`);

    noticing(false);
    hold(() => edit(change("文字")), () => {});
    await ways[way]();
  }
});

test("保存は、確定前の値が届いてから行い、断られても行う", async () => {
  const { accepted, change } = file(5);
  const { shown, save, draft, edit } = editing();
  shown(5);
  const { hold } = draft();
  const write = async () => void accepted.push("保存");

  hold(() => edit(change("幅")), () => {});
  await save(write);
  assert.deepEqual(accepted.splice(0), ["幅", "保存"]);

  hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});
  await save(write);
  assert.deepEqual(accepted, ["保存"]);
});

test("プレビューは、確定前の値と、前の変更が確定して、画面に出てから始める。値が断られたら、始めない", async () => {
  const { accepted, change } = file(5);
  const { shown, whenSettled, draft, edit } = editing();
  shown(5);
  const seen: string[] = [];
  draft().hold(() => edit(change("色")), () => {});
  const before = edit(change("移動"));
  const started = whenSettled(() => seen.push("始める"));
  assert.deepEqual([seen, accepted], [[], []]);
  await Promise.all([before, started]);
  assert.deepEqual([seen, accepted], [[], ["色", "移動"]], "変えた文書が画面に届く前に始めた");
  shown(7);
  assert.deepEqual(seen, ["始める"]);

  draft().hold(() => edit(() => Promise.reject(new Error("ロック中"))), () => {});
  await assert.rejects(whenSettled(() => seen.push("断られた")));
  shown(8);
  assert.deepEqual(seen, ["始める"]);
});

test("編集を続けるのは、保存と、続けると頼んだ確定だけにする。ほかの操作では、値の入力を終える", async () => {
  const { change } = file(5);
  const { shown, draft, edit, step, save, settle, confirm, turnPage, finish } = editing();
  shown(5);
  const stays: Record<string, [() => Promise<unknown>, boolean]> = {
    保存: [() => save(async () => {}), true],
    終了: [() => settle(), true],
    別名で保存: [() => confirm(), false],
    ページの切り替え: [() => turnPage(), false],
    一覧へ戻る: [() => finish(), false],
    ほかの変更: [() => edit(change("複製")), false],
    取り消し: [() => step(change("取り消し")), false],
  };
  for (const [name, [act, wanted]] of Object.entries(stays)) {
    const seen: boolean[] = [];
    draft().hold((stay) => void seen.push(stay), () => {});
    await act();
    assert.deepEqual(seen, [wanted], name);
  }
});

test("終了の前は、返事を待つ間に打ち足した値も送り、断られても、知らせが出ていても、確定前の値がなくなるまで続ける", async () => {
  const lock = () => Promise.reject(new Error("ロック中"));
  const cases: Record<string, { first: (change: ReturnType<typeof file>["change"]) => (base: number) => Promise<number>; notice: boolean; accepted: string[]; state: DraftState }> = {
    打ち足した: { first: (change) => change("70"), notice: false, accepted: ["70", "701"], state: "none" },
    断られた後に打ち足した: { first: () => lock, notice: false, accepted: ["701"], state: "refused" },
    断られた知らせが出ている: { first: (change) => change("70"), notice: true, accepted: ["70", "701"], state: "none" },
  };
  for (const [name, { first, notice, accepted: wanted, state }] of Object.entries(cases)) {
    const { accepted, change } = file(5);
    const reports: DraftState[] = [];
    const { shown, settle, draft, edit, noticing } = editing((state) => reports.push(state));
    shown(5);
    noticing(notice);
    const { hold } = draft();
    hold(() => edit(first(change)), () => {});
    const settling = settle();
    hold(() => edit(change("701")), () => {});
    await settling;
    await settled();
    assert.deepEqual([accepted, reports], [wanted, ["held", state]], `${name}: 「held」のまま残ると、Go は 2 秒で忘れ、次の終了で、打った値を聞かずに終わる`);
  }
});

test("確定前の値があるか、断られたかを、変わるたびに順番に知らせる", async () => {
  const { change } = file(5);
  const reports: DraftState[] = [];
  const { shown, confirm, draft, edit } = editing((state) => reports.push(state));
  shown(5);
  const [name, width] = [draft(), draft()];
  const refuse = () => edit(() => Promise.reject(new Error("ロック中")));

  name.hold(() => edit(change("名前")), () => {});
  name.hold(() => edit(change("名前の続き")), () => {});
  await settled();
  assert.deepEqual(reports, ["held"]);
  name.confirm();
  width.hold(() => edit(change("幅")), () => {});
  await settled();
  assert.deepEqual(reports, ["held"], "前の欄が届いても、次の欄に確定前の値がある");
  await confirm();
  await settled();
  assert.deepEqual(reports.splice(0), ["held", "none"]);

  name.hold(() => undefined, () => {});
  name.confirm();
  await settled();
  assert.deepEqual(reports.splice(0), ["held", "none"], "読めない値は、送らずに捨てる");

  name.hold(refuse, () => {});
  width.hold(() => edit(change("幅")), () => {});
  await assert.rejects(confirm());
  await settled();
  assert.deepEqual(reports.splice(0), ["held", "refused"], "1 つでも断られたら、断られたと知らせる");
  width.hold(() => edit(change("幅")), () => {});
  await confirm();
  await settled();
  assert.deepEqual(reports, ["held", "none"]);
});

test("欄を通らない変更も、送っている間は確定前の値があると知らせ、断られたらそう知らせる", async () => {
  const { change } = file(5);
  const reports: DraftState[] = [];
  const { shown, edit } = editing((state) => reports.push(state));
  shown(5);

  await Promise.all([edit(change("書体")), edit(change("揃え"))]);
  await settled();
  assert.deepEqual(reports.splice(0), ["held", "none"]);

  await assert.rejects(edit(() => Promise.reject(new Error("ロック中"))));
  await settled();
  assert.deepEqual(reports, ["held", "refused"]);
});

test("画面を読み込んだら、描く前に、前の画面が残した確定前の値の印を消す", () => {
  const main = readFileSync(join(import.meta.dirname, "../main.tsx"), "utf8");
  assert.deepEqual(
    main.match(/^(?:setDraft\(.*?\)|createRoot)/gm),
    ['setDraft("none")', "createRoot"],
    '印が残ると、読み込み直した後に、ファイルを開くことも、別名で保存することもできない。直し方: main.tsx で、createRoot より前に setDraft("none") を 1 回呼ぶ',
  );
});

test("確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる", async () => {
  const { change } = file(5);
  const { shown, step, draft, edit } = editing();
  shown(5);
  let dropped = 0;
  const { hold, confirm } = draft();
  const drop = () => void dropped++;

  hold(() => edit(change("幅")), drop);
  confirm();
  await settled();
  assert.equal(dropped, 0);
  shown(6);
  assert.equal(dropped, 1);

  hold(() => edit(change("幅")), drop);
  await step(change("取り消し"));
  await settled();
  assert.equal(dropped, 1);
  shown(8);
  assert.equal(dropped, 2, "取り消した後の文書だけが届いても捨てる");

  hold(() => edit(() => Promise.reject(new Error("ロック中"))), drop);
  confirm();
  await settled();
  assert.equal(dropped, 3);
  hold(() => undefined, drop);
  confirm();
  assert.equal(dropped, 4);
});

test("取り消した後にすることは、その番号の文書が表示されてから、取り消した順に行う", () => {
  const done: string[] = [];
  const { shown, whenShown } = editing();
  shown(5);
  whenShown(6, () => done.push("1 回目"));
  whenShown(7, () => done.push("2 回目"));
  whenShown(8, () => done.push("3 回目"));
  assert.deepEqual(done, []);

  shown(6);
  assert.deepEqual(done, ["1 回目"]);

  shown(8);
  assert.deepEqual(done, ["1 回目", "2 回目", "3 回目"]);

  whenShown(8, () => done.push("文書が先に届いた"));
  assert.deepEqual(done, ["1 回目", "2 回目", "3 回目", "文書が先に届いた"]);
});

test("最新の文書から作る変更は、前の変更が届いてから文書を読み、読んだ文書の番号で送る", async () => {
  const { accepted, change } = file(5);
  const { shown, draft, edit } = editing();
  shown(5);
  const load = async () => ({ document: [...accepted], revision: 5 + accepted.length });
  const align = onLatest(load, ({ document, revision }) => change(`${document} の後に揃える`)(revision));

  draft().hold(() => edit(change("幅")), () => {});
  await Promise.allSettled([edit(align), edit(align)]);

  assert.deepEqual(accepted, ["幅", "幅 の後に揃える", "幅,幅 の後に揃える の後に揃える"]);
});
