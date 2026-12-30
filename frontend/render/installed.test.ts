import assert from "node:assert/strict";
import { test } from "node:test";
import { findFonts, listenFonts, readFont } from "./installed.ts";

test("書体のデータは、404 のときだけ、ないものとして扱う。ほかの失敗は、例外にする", async (t) => {
  let status = 200;
  t.mock.method(globalThis, "fetch", async () => new Response("書体", { status }));
  assert.equal(new TextDecoder().decode(await readFont("HiraginoSans-W6")), "書体");
  status = 404;
  assert.equal(await readFont("Gone"), undefined);
  for (status of [400, 500, 503]) await assert.rejects(readFont("HiraginoSans-W6"));
});

test("Mac にある書体を、名前だけで尋ねる。書体の一覧は求めない", async (t) => {
  const asked: URL[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    asked.push(new URL(path, "http://localhost"));
    return Response.json([{ name: "HiraginoSans-W6", family: "ヒラギノ角ゴシック", style: "W6", weight: 0.3, italic: false }]);
  });
  assert.deepEqual(await findFonts(["HiraginoSans-W6", "Gone & Lost+1"]), ["HiraginoSans-W6"]);
  assert.deepEqual(
    asked.map(({ pathname, searchParams }) => [pathname, searchParams.getAll("name")]),
    [["/system-fonts", ["HiraginoSans-W6", "Gone & Lost+1"]]],
  );
});

test("書体の一覧を読めなければ、1 つもないとは伝えない。次に開いたときに読み直す", async (t) => {
  const zapfino = { name: "Zapfino", family: "Zapfino", style: "Regular", weight: 0, italic: false };
  const answers = [() => new Response("", { status: 500 }), () => Promise.reject(new TypeError("切れた")), () => Response.json([zapfino])];
  t.mock.method(globalThis, "fetch", async () => answers.shift()!());
  const shown: Parameters<Parameters<typeof listenFonts>[0]>[0][] = [];
  const open = async () => {
    const close = listenFonts((listed) => shown.push(listed));
    await new Promise(setImmediate);
    return close;
  };
  await open();
  await open();
  const failed = { loading: "ほかの書体は、まだ読み込めていません" };
  assert.deepEqual(shown.splice(0), [failed, failed], "直し方: frontend/render/installed.ts の listenFonts は、読めなければ、一覧の代わりに理由の文を渡す。空の一覧を渡すと、使っている書体が、Mac にない書体と同じに、選べない行になる");
  const close = await open();
  assert.deepEqual(shown, [{ found: [zapfino] }]);
  close();
  listenFonts((listed) => shown.push(listed))();
  await new Promise(setImmediate);
  assert.equal(shown.length, 1, "閉じた後は、渡さない");
});
