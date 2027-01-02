import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { unconfirmed } from "./library.ts";
import { editorOf, leaving, noticeOf, returnTo, type Screen, switching, withMissing } from "./switching.ts";

const setUp = (failing: "closeOthers" | "openFile" | "recover" | "" = "", cause = "unknown") => {
  const calls: string[] = [];
  const answer = (name: string, id: string) => async (...args: string[]) => {
    calls.push([name, ...args].join(" "));
    await new Promise(setImmediate);
    if (name === failing) throw new Error(name, { cause });
    return id;
  };
  const files = {
    openFile: answer("openFile", ""),
    closeOthers: answer("closeOthers", ""),
    createFile: answer("createFile", "new"),
    saveAs: answer("saveAs", "copy"),
    recover: answer("recover", "restored"),
    show: async (id: string) => void calls.push(`現在のファイル ${id}`),
  };
  return { calls, ...switching(files, () => ({ chosen: () => true, show: async (...ids) => void calls.push(["show", ...ids].join(" ")) })) };
};

test("選んだファイルを開き、前のファイルを閉じてから、編集画面に移る", async () => {
  const { calls, open } = setUp();
  await open("a");

  assert.deepEqual(calls, ["openFile a", "closeOthers a", "show a", "現在のファイル a"]);
});

test("前のファイルを保存できなければ、編集画面に移らない", async () => {
  const { calls, open } = setUp("closeOthers");
  await open("a");

  assert.deepEqual(calls, ["openFile a", "closeOthers a"]);
});

test("確定した値がまだ届いていなければ、編集画面に移らず、失敗を返す", async () => {
  const { calls, open } = setUp("closeOthers", "draft");
  await assert.rejects(open("a"));

  assert.deepEqual(calls, ["openFile a", "closeOthers a"]);
});

test("別名で保存したら、ほかのファイルを保存できなくても、新しいファイルの編集画面に移る", async () => {
  const { calls, saveAs } = setUp("closeOthers");
  await saveAs("a", "a コピー");

  assert.deepEqual(calls, ["saveAs a a コピー", "closeOthers copy", "show copy a"]);
});

test("編集画面を離れる前に確定を待ち、断られたら離れない。離れた後は、前の編集画面を待たない", async () => {
  const shown: string[] = [];
  const { whenLeaving, leaveFor } = leaving((screen: string) => shown.push(screen));
  await leaveFor("編集");
  let settle = { accept: () => {}, refuse: () => {} };
  const stop = whenLeaving(() => new Promise<void>((accept, refuse) => (settle = { accept, refuse })));

  const refused = leaveFor("ほかのファイル");
  settle.refuse();
  await assert.rejects(refused);
  assert.deepEqual(shown, ["編集"], "断られた");

  const left = leaveFor("一覧");
  await new Promise(setImmediate);
  assert.deepEqual(shown, ["編集"], "まだ届いていない");
  settle.accept();
  await left;
  stop();
  void leaveFor("次の編集");
  await new Promise(setImmediate);
  assert.deepEqual(shown, ["編集", "一覧", "次の編集"]);
});

const WAITS_FOR_OPENING = "開く途中の操作を追い越した。直し方: files/switching.ts の switching で、alone でなく afterOthers に渡して始める";

const wait = () => new Promise<void>((done) => setImmediate(done));

const setUpScreens = () => {
  const shown: string[] = [];
  const { choose, ...rest } = leaving((screen: string) => shown.push(screen));
  const opened: string[] = [];
  const closedOthers: string[] = [];
  const current: string[] = [];
  let made = 0;
  const openFile = async (id: string) => {
    opened.push(id);
    await wait();
  };
  const closeOthers = async (id: string) => {
    closedOthers.push(id);
    await wait();
  };
  const show = async (id: string) => void current.push(id);
  const files = { openFile, closeOthers, show, createFile: async () => `new${++made}`, saveAs: async () => "copy", recover: async () => "restored" };
  const turn = () => {
    const { chosen, show } = choose();
    return { chosen, show };
  };
  return { shown, opened, closedOthers, current, ...rest, ...switching(files, turn) };
};

test("ない書体は、調べたファイルの編集画面だけに知らせる", () => {
  const told = withMissing("a", ["Gone"]);
  assert.deepEqual(told({ name: "editor", fileId: "a" }), { name: "editor", fileId: "a", missing: ["Gone"] });
  assert.deepEqual(told({ name: "editor", fileId: "b" }), { name: "editor", fileId: "b" });
  assert.deepEqual(told({ name: "files" }), { name: "files" });
});

test("知らせに答えたファイルを別名で保存したら、もう一度知らせない。ほかのファイルを開いたら、調べて知らせる", () => {
  const answered = withMissing("a", [])({ name: "editor", fileId: "a", missing: ["Gone"] });
  const found = (screen: Screen) => withMissing("b", ["Gone"])(screen);
  assert.deepEqual(found(editorOf("b", "a", "2")(answered)), { name: "editor", fileId: "b", missing: [], page: "2" });
  assert.deepEqual(found(editorOf("b", "c")(answered)), { name: "editor", fileId: "b", missing: ["Gone"] });
  assert.deepEqual(found(editorOf("b")(answered)), { name: "editor", fileId: "b", missing: ["Gone"] });
});

test("開いているファイルを別名で保存したら、見ていたページから始める。表示していないファイルと一覧から別名で保存したファイルと、開き直したファイルは、先頭のページから始める", () => {
  const editing: Screen = { name: "editor", fileId: "a", page: "前の別名で保存で渡したページ" };
  const first = { name: "editor", fileId: "b" };
  assert.deepEqual(editorOf("b", "a", "3")(editing), { ...first, page: "3" });
  assert.deepEqual(editorOf("b", "a")(editing), { ...first, page: undefined }, "見ていたページがない");
  assert.deepEqual(editorOf("b", "c", "3")(editing), first, "表示していないファイル");
  assert.deepEqual(editorOf("b", "a", "3")({ name: "files" }), first, "一覧から");
  assert.deepEqual(editorOf("b", undefined, "3")(editing), first, "開き直した");
});

test("編集画面は、見ているページをいつも知らせ、別名で保存した画面は、最後に知らせたページから始める", () => {
  const pageLines = (path: string) =>
    readFileSync(join(import.meta.dirname, path), "utf8")
      .split("\n")
      .filter((line) => /pageSeen|firstPage|known = |\(known/.test(line) && !line.startsWith("export function"))
      .map((line) => line.trim());
  assert.deepEqual(pageLines("../App.tsx"), [
    "const pageSeen = useRef<string>(undefined);",
    "return { chosen, show: (fileId, copied) => show(editorOf(fileId, copied, pageSeen.current)) };",
    "firstPage={screen.page}",
    "pageSeen={pageSeen}",
  ]);
  assert.deepEqual(pageLines("../editor/EditorScreen.tsx"), [
    "firstPage?: string;",
    "pageSeen: RefObject<string | undefined>;",
    "const [opened, setOpened] = useState(firstPage ? [firstPage] : []);",
    "const known = withShownPage(opened, pages);",
    "if (known !== opened) setOpened(known);",
    "const page = shownPage(known, pages);",
    "useEffect(() => void (pageSeen.current = page?.id ?? firstPage), [pageSeen, page?.id, firstPage]);",
  ]);
});

test("ない書体の知らせは、ほかのダイアログが出ている間は待つ。知らせが出ている間も、メニューの操作を受け付けない", () => {
  const editor = { name: "editor", fileId: "a" } as const;
  const told = { ...editor, missing: ["Gone"] };
  const none = { naming: undefined, copying: undefined, asking: undefined, failure: undefined, unsaved: undefined };
  const others = Object.keys(none).map((dialog) => ({ ...none, [dialog]: {} }));
  assert.deepEqual(noticeOf(told, none), { missing: ["Gone"], waiting: false, covered: true });
  assert.deepEqual(others.map((dialogs) => noticeOf(told, dialogs)), others.map(() => ({ missing: ["Gone"], waiting: true, covered: true })));
  for (const screen of [editor, { ...editor, missing: [] }, { name: "files" }, { name: "access" }] as const) {
    assert.deepEqual([none, ...others].map((dialogs) => noticeOf(screen, dialogs)), [{ missing: [], waiting: false, covered: false }, ...others.map(() => ({ missing: [], waiting: true, covered: true }))]);
  }
});

test("画面を替える操作が重なったら、最後に受け付けた方の画面を残す", async () => {
  const { shown, leaveFor, whenLeaving, open, create } = setUpScreens();

  for (const start of [() => open("a"), () => create("folder", "無題")]) {
    for (const screen of ["AI接続", "別のフォルダ"]) {
      const started = start();
      await leaveFor(screen);
      await started;
      assert.deepEqual(shown.splice(0), [screen]);
    }
  }

  await leaveFor("AI接続");
  await Promise.all([open("a"), open("受け付けない")]);
  assert.deepEqual(shown.splice(0), ["AI接続", "a"]);

  whenLeaving(wait);
  const [back] = await Promise.allSettled([leaveFor("一覧"), leaveFor("AI接続")]);
  assert.deepEqual([back.status, shown], ["rejected", ["AI接続"]], "確定を待つ間に押した");
});

test("開く途中で別の画面を選んだ後は、次に押した 1 つを待たせてから開く", async () => {
  const { shown, opened, leaveFor, open, create } = setUpScreens();
  const opening = open("a");
  await leaveFor("別のフォルダ");
  await Promise.all([open("b"), create("folder", "受け付けない"), opening]);
  assert.deepEqual([shown.splice(0), opened.splice(0)], [["別のフォルダ", "b"], ["a", "b"]]);

  const again = open("a");
  await leaveFor("別のフォルダ");
  const waiting = open("やめる");
  await leaveFor("AI接続");
  await Promise.all([create("folder", "無題"), create("folder", "2 度押し"), waiting, again]);
  assert.deepEqual([shown, opened], [["別のフォルダ", "AI接続", "new1"], ["a", "new1"]]);
});

test("開く途中で別の画面を選んだら、ほかのファイルを閉じず、現在のファイルも替えない", async () => {
  const { closedOthers, current, leaveFor, open } = setUpScreens();
  const opening = open("a");
  await leaveFor("AI接続");
  await opening;
  assert.deepEqual([closedOthers, current], [[], []], "開く途中");

  const closing = open("b");
  await wait();
  assert.deepEqual(closedOthers, ["b"]);
  await leaveFor("AI接続");
  await closing;
  assert.deepEqual(current, [], "閉じる途中");

  await open("c");
  assert.deepEqual(current, ["c"]);
});

test("「編集に戻る」は、終了をすぐに取りやめ、画面が替わってから現在のファイルを替える。断られたら替えない", async () => {
  const back = async (edit: () => Promise<void>) => {
    const calls: string[] = [];
    const call = (name: string) => async (...ids: string[]) => void calls.push([name, ...ids].join(" "));
    const returned = returnTo("a", { keepEditing: call("keepEditing"), show: call("show") }, async (id) => {
      calls.push(`確定を待つ ${id}`);
      await edit();
      calls.push("画面が替わる");
    });
    return { calls, returned };
  };
  const accepted = await back(() => new Promise((done) => setImmediate(done)));
  await accepted.returned;
  assert.deepEqual(accepted.calls, ["keepEditing", "確定を待つ a", "画面が替わる", "show a"], "画面が替わる前に、AI の現在のファイルを替えた。直し方: files/switching.ts の returnTo で、edit を待ってから show を呼ぶ");

  const refused = await back(() => Promise.reject(new Error("ロック中")));
  await assert.rejects(refused.returned);
  assert.deepEqual(refused.calls, ["keepEditing", "確定を待つ a"]);
});

test("一覧へ戻るのを待つ間に、表示中のファイルの「編集に戻る」を選ぶと、編集画面に残る", async () => {
  const { shown, leaveFor, whenLeaving, stay } = setUpScreens();
  whenLeaving(wait);
  const back = assert.rejects(leaveFor("一覧"));
  await returnTo("a", { keepEditing: wait, show: wait }, stay);
  await back;
  assert.deepEqual(shown, []);
});

test("別名で保存は、確定が済んでからコピーを作る。断られるか、2 秒待っても済まなければ、作らない。待ち切れなかったときだけ、まだ入れている途中だと返す", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const copied: string[] = [];
  const { whenLeaving, whenConfirmed } = leaving(() => {});
  const saveAs = whenConfirmed(async (id: string, name: string) => {
    copied.push(`${id} ${name}`);
    return "copy";
  });
  assert.equal(await saveAs("一覧から", "コピー"), "copy");

  let settle = { accept: () => {}, refuse: (_: Error) => {} };
  whenLeaving(() => new Promise<void>((accept, refuse) => (settle = { accept, refuse })));
  const accepted = saveAs("届く", "コピー");
  await new Promise(setImmediate);
  assert.deepEqual(copied, ["一覧から コピー"], "まだ届いていない");
  settle.accept();
  await accepted;

  const refused = saveAs("断られる", "コピー");
  settle.refuse(new Error("ロック中"));
  await assert.rejects(refused, (error: Error) => unconfirmed(error) === "");
  const late = saveAs("届かない", "コピー");
  t.mock.timers.tick(2000);
  await assert.rejects(late, (error: Error) => unconfirmed(error) !== "");
  assert.deepEqual(copied, ["一覧から コピー", "届く コピー"]);
});

test("画面を替える操作は、どれも確定を待つ", () => {
  const app = readFileSync(join(import.meta.dirname, "../App.tsx"), "utf8");
  assert.deepEqual(app.match(/.*setScreen.*/g)?.map((line) => line.trim()), [
    'const [screen, setScreen] = useState<Screen>({ name: "files" });',
    "const [{ whenLeaving, whenConfirmed, unlessRefused, dropQuit, choose, leaveFor, stay }] = useState(() => leaving(setScreen));",
    "onMissing={(fonts) => setScreen(withMissing(screen.fileId, fonts))}",
  ]);
  assert.deepEqual(
    app.match(/\w+\(documents\.saveAs\b|documents\.(?:saveAs|openFile|closeOthers|createFile|recover)\b/g),
    ["whenConfirmed(documents.saveAs"],
    "コピーを作ると元のファイルは閉じるので、後から断られた文字が消える。ファイルを直接開くと、途中のほかの操作を追い越す。直し方: documents.saveAs は whenConfirmed を通して switching に渡す。ファイルを替える操作は、どれも switching が返す関数を使う",
  );
});

test("「もう一度保存」は、欄に残した値を確定してから保存する。断られても、2 秒待っても届かなくても、保存する", () => {
  const app = readFileSync(join(import.meta.dirname, "../App.tsx"), "utf8");
  const retry = app.match(/onRetry=\{\(\) => \{([^]*?)\n {12}\}\}/)?.[1]?.replace(/\s/g, "");
  assert.equal(
    retry,
    "dropQuit();whenConfirmed(async()=>{})().catch(ignore).then(()=>{answered(failure);returndocuments.save(failure.document.id);}).catch(ignore);",
    "知らせが出ている間、打った値は欄に残っている。確定せずに保存すると、「保存済み」と出たのに、その値が入っていない。確定より先に知らせを閉じると、戻ったキャンバスの文字を、後の確定が閉じ、続けて打った delete で要素が消える。直し方: 確定を待ち、断られても、知らせを閉じてから documents.save を呼ぶ",
  );
});

test("「保存せずに終了」は、欄に残した値を確定してから終了する。断られたら終了せず、2 秒待っても届かなければ終了する", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { whenLeaving, unlessRefused } = leaving(() => {});
  let settle = { accept: () => {}, refuse: (_: Error) => {} };
  whenLeaving(() => new Promise<void>((accept, refuse) => (settle = { accept, refuse })));
  const quits: string[] = [];
  const quit = (name: string) => unlessRefused(async () => void quits.push(name));

  const accepted = quit("届く");
  await new Promise(setImmediate);
  assert.deepEqual(quits, [], "先に終了を頼むと、閉じたファイルに値を送って断られ、終了が止まる");
  settle.accept();
  await accepted;

  const refused = quit("断られる");
  settle.refuse(new Error("ロック中"));
  await assert.rejects(refused);
  const late = quit("届かない");
  t.mock.timers.tick(1999);
  await new Promise(setImmediate);
  assert.deepEqual(quits, ["届く"]);
  t.mock.timers.tick(1);
  await late;
  assert.deepEqual(quits, ["届く", "届かない"]);

  const app = readFileSync(join(import.meta.dirname, "../App.tsx"), "utf8");
  assert.match(app, /onQuit=\{\(\) => unlessRefused\(\(\) => documents\.quitWithoutSaving\(/, "直し方: App.tsx の onQuit は、documents.quitWithoutSaving を unlessRefused に渡す");
});

type Buttons = ReturnType<typeof leaving<string>>;

test("「保存せずに終了」の確定を待つ間に、ほかのボタンを押したら、終了しない。待っていた一覧への移動は、「編集に戻る」だけが取りやめる", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const press = {
    編集に戻る: ({ stay }: Buttons) => stay(),
    "ほかのファイルの「編集に戻る」": ({ leaveFor }: Buttons) => leaveFor("ほかのファイル"),
    "「もう一度保存」と「別名で保存」": ({ dropQuit }: Buttons) => dropQuit(),
  };
  for (const [button, act] of Object.entries(press))
    for (const late of [false, true]) {
      const buttons: Buttons = leaving(() => {});
      const waiting: (() => void)[] = [];
      buttons.whenLeaving(() => new Promise<void>((accept) => waiting.push(accept)));
      const settle = () => waiting.forEach((accept) => accept());
      let quits = 0;
      const quit = buttons.unlessRefused(async () => void quits++);
      const pressed = act(buttons);
      if (late) t.mock.timers.tick(2000);
      else settle();
      await quit;
      assert.equal(quits, 0, `${button}を後から押したのに、${late ? "2 秒たつ" : "確定が済む"}と終了した`);
      settle();
      await pressed;
      const again = buttons.unlessRefused(async () => void quits++);
      settle();
      await again;
      assert.equal(quits, 1, `${button}の後に、もう一度「保存せずに終了」を押しても、終了しない`);
    }

  const { shown, whenLeaving, leaveFor, dropQuit } = setUpScreens();
  whenLeaving(wait);
  const back = leaveFor("一覧");
  await dropQuit();
  await back;
  assert.deepEqual(shown, ["一覧"], "先に押した「<」まで取りやめた");

  const app = readFileSync(join(import.meta.dirname, "../App.tsx"), "utf8");
  assert.match(app, /onSaveAs=\{\(\) => dropQuit\(\)/, "直し方: App.tsx の onSaveAs は、名前の画面を出す前に dropQuit を呼ぶ");
});

test("編集画面の「<」は、先に確定を待たずに、画面を替える操作へつなぐ", () => {
  const editor = readFileSync(join(import.meta.dirname, "../editor/EditorScreen.tsx"), "utf8");
  const back = editor.match(/className="back".*onClick=\{(.*)\}>/)?.[1];
  const waiting = editor.match(/.*\.finish\(\).*/g)?.map((line) => line.trim());
  assert.deepEqual(
    [back, waiting],
    ["onBack", ["return edits.finish();"]],
    "先に待つと、待つ間に押した AI接続や「編集に戻る」より、「<」が後に押したことになる。直し方: EditorScreen.tsx の「<」は onBack だけを呼び、確定は whenLeaving で待つ",
  );
});

test("断られた知らせが出ている間は、ページの切り替えにも、別名で保存と保存失敗の画面にも、知らせがあることを伝える。⌘S は受け付ける", () => {
  const editor = readFileSync(join(import.meta.dirname, "../editor/EditorScreen.tsx"), "utf8");
  const found = [/const open = .*?edits\.(\w+)\(\)/, /edits\.noticing\((.*?)\)[,;]/, /const asking = (.*);/, /command === "save" && (.*)\) \{/].map((line) => editor.match(line)?.[1]);
  assert.deepEqual(
    found,
    ["turnPage", "!!refused", "!!deletingId || !!asked || !!refused", "(!covered || refused)"],
    "断られた文字は知らせの中にしか残っていないので、離れると消える。直し方: ページは edits.turnPage を通して替え、refused を edits.noticing と onAsking の両方に伝える。⌘S は離れないので、知らせの間も保存する",
  );
});

test("復元したら、新しいファイルの編集画面に移る", async () => {
  const { calls, recover } = setUp();
  await recover("copy");

  assert.deepEqual(calls, ["recover copy", "openFile restored", "closeOthers restored", "show restored", "現在のファイル restored"]);
});

test("復元できなければ、失敗を返し、何も開かない", async () => {
  const { calls, recover } = setUp("recover");
  await assert.rejects(recover("copy"));

  assert.deepEqual(calls, ["recover copy"]);
});

test("ファイルを作るか開く間は、次の操作を受け付けない", async () => {
  const { calls, create, open } = setUp();
  await Promise.all([create("folder", "無題"), create("folder", "無題"), open("a")]);
  assert.deepEqual(calls, ["createFile folder 無題", "openFile new", "closeOthers new", "show new", "現在のファイル new"]);

  calls.length = 0;
  await Promise.all([open("a"), create("folder", "無題")]);
  assert.deepEqual(calls, ["openFile a", "closeOthers a", "show a", "現在のファイル a"]);
});

test("別名で保存する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない", async () => {
  const { calls, open, saveAs } = setUp();
  const copied = "saveAs c c コピー, closeOthers copy, show copy c";
  await Promise.all([open("b"), saveAs("c", "c コピー")]);
  assert.equal(calls.join(", "), `openFile b, closeOthers b, show b, 現在のファイル b, ${copied}`, WAITS_FOR_OPENING);

  calls.length = 0;
  await Promise.all([saveAs("c", "c コピー"), open("b")]);
  assert.equal(calls.join(", "), copied);
});

test("復元する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない", async () => {
  const { calls, open, recover } = setUp();
  const restored = "recover copy, openFile restored, closeOthers restored, show restored, 現在のファイル restored";
  await Promise.all([open("b"), recover("copy")]);
  assert.equal(calls.join(", "), `openFile b, closeOthers b, show b, 現在のファイル b, ${restored}`, WAITS_FOR_OPENING);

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
