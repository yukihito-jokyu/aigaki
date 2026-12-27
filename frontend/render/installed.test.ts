import assert from "node:assert/strict";
import { test } from "node:test";
import { findFonts, readFont } from "./installed.ts";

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
