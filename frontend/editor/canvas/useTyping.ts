import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LaidOut } from "../../render/layout.ts";
import { type Engine, layOut, linesOf } from "../../render/paragraph.ts";
import { type Rect, textsOf } from "../../render/scene.ts";
import type { Editing } from "../../sync/editing.ts";
import { contains, type Point } from "../tools/selection.ts";
import { finishing, rewrite, type Writing, withWriting } from "../tools/texts.ts";
import { converting, ENDING_KEYS, leansBack, moveOf } from "./caret.ts";
import { type Field, openField, type Typed } from "./typing.ts";
import type { View } from "./view.ts";

type Open = { writing: Writing; typed?: Typed; upstream: boolean };

export type Marks = { caret: Rect; selection: Rect[]; underline: Rect[] };

export function useTyping(host: { current: HTMLElement | null }, engine: Engine | undefined, document: LaidOut, pageId: string | undefined, view: View | undefined, edits: Editing, arriving: Writing[], onWrite: (writing: Writing) => void, covered: boolean) {
  const [open, setOpen] = useState<Open>();
  const [draft] = useState(() => edits.draft());
  const field = useRef<Field>(undefined);
  const hold = useRef(() => {});
  const [confirm] = useState(() => () => {
    if (field.current) hold.current();
    draft.confirm();
  });
  const goal = useRef<number>(undefined);
  const dragging = useRef(false);
  const interrupted = useRef<{ from: Writing; typed: Typed }>(undefined);
  const writing = open?.writing;

  const shown = useMemo(
    () => (engine ? [...arriving, ...(writing ? [writing] : [])].reduce((document, writing) => withWriting(engine, document, writing), document) : document),
    [engine, document, arriving, writing],
  );
  const node = useMemo(() => {
    const page = shown.pages?.find(({ id }) => id === writing?.page);
    return page && textsOf(shown, page).find(({ id }) => id === writing?.id);
  }, [shown, writing?.page, writing?.id]);
  const paragraph = useMemo(() => (engine && node ? layOut(engine, node, node.width) : undefined), [engine, node]);
  useEffect(() => () => paragraph?.delete(), [paragraph]);
  const lines = useMemo(() => engine && node && paragraph && linesOf(engine, paragraph, node.text), [engine, node, paragraph]);

  const latest = { onWrite, lines, open, node, covered };
  const now = useRef(latest);
  useLayoutEffect(() => {
    now.current = latest;
  });

  const close = () => {
    const text = field.current!.close();
    field.current = undefined;
    setOpen(undefined);
    return text;
  };
  const select = (anchor: number, focus: number, upstream: boolean) => {
    field.current!.select(anchor, focus);
    setOpen((open) => open && { ...open, upstream });
  };
  const press = (event: KeyboardEvent) => {
    const { lines, open } = now.current;
    if (converting(event)) return;
    if (ENDING_KEYS.includes(event.key)) {
      event.preventDefault();
      confirm();
      return;
    }
    const typed = open?.typed;
    const move = typed && lines && moveOf(event, lines, { at: typed.focus, upstream: open.upstream }, goal.current, typed.text.length);
    goal.current = move?.goal;
    if (!move) return;
    event.preventDefault();
    select(event.shiftKey ? typed.anchor : move.at, move.at, move.upstream);
  };

  const start = (from: Writing, typed: Typed = { text: from.text, anchor: from.text.length, focus: from.text.length }) => {
    confirm();
    if (now.current.covered) {
      interrupted.current = { from, typed };
      return;
    }
    const begun = { from };
    const opened = openField(host.current!, from.text, {
      onType: (typed) => {
        if (typed.text !== begun.from.text) hold.current();
        setOpen((open) => {
          if (!open) return open;
          const { writing } = open;
          const upstream = leansBack({ text: writing.text, focus: open.typed?.focus, upstream: open.upstream }, typed);
          return { writing: writing.text === typed.text ? writing : { ...writing, text: typed.text }, typed, upstream };
        });
      },
      onKey: press,
      onLeave: () => {
        if (now.current.covered) interrupted.current = { from: begun.from, typed: opened.typed() };
        confirm();
      },
    });
    field.current = opened;
    setOpen({ writing: from, upstream: false });
    const finish = finishing(begun, (stay) => (stay ? opened.typed().text : close()), (writing) => now.current.onWrite(writing));
    hold.current = () => draft.hold(finish, () => {});
    hold.current();
    opened.focus();
    opened.select(typed.anchor, typed.focus);
  };

  useEffect(() => confirm, [confirm, pageId]);

  useEffect(() => {
    if (covered || !interrupted.current) return;
    const { from, typed } = interrupted.current;
    interrupted.current = undefined;
    const page = shown.pages?.find(({ id }) => id === pageId);
    const text = page && textsOf(shown, page).find(({ id }) => id === from.id);
    const untouched = page?.id === from.page && !from.text && !typed.text;
    const writing = text ? typed.text && rewrite(shown, page, text) : untouched ? from : undefined;
    if (writing) start(writing, typed);
  }, [covered]);

  const placeAt = (at: Point) => {
    const { lines, node } = now.current;
    return lines && node && lines.placeAt({ x: at.x - node.x, y: at.y - node.y });
  };

  useLayoutEffect(() => {
    if (!field.current || !lines || !node || !view || !open?.typed) return;
    const { left, top } = host.current!.getBoundingClientRect();
    const { zoom } = view;
    const place = open.typed.marked ? { at: open.typed.marked.from, upstream: false } : { at: open.typed.focus, upstream: open.upstream };
    const caret = lines.caret(place);
    const at = (x: number, y: number) => ({ x: left + (x - view.x) * zoom, y: top + (y - view.y) * zoom });
    field.current.follow(
      { ...at(node.x, node.y), width: node.width * zoom, height: node.height * zoom, fontSize: node.fontSize * zoom, lineHeight: caret.height * zoom, align: node.align, wraps: !node.autoWidth },
      at(node.x + caret.x, node.y + caret.y),
    );
  });

  const typing = !!open?.typed;
  return {
    shown,
    typing,
    marks: typing && lines && node ? marksOf(lines, node, open.typed!, open.upstream) : undefined,
    start,
    finish: confirm,
    press(at: Point, extend: boolean): boolean {
      if (!typing || !node || !contains(node, at)) return false;
      const place = placeAt(at)!;
      goal.current = undefined;
      select(extend ? open.typed!.anchor : place.at, place.at, place.upstream);
      dragging.current = true;
      return true;
    },
    drag(at: Point): boolean {
      if (!typing) dragging.current = false;
      if (!dragging.current) return false;
      const place = placeAt(at)!;
      select(open!.typed!.anchor, place.at, place.upstream);
      return true;
    },
    release(): boolean {
      const was = dragging.current;
      dragging.current = false;
      return was;
    },
    pointAt(at: Point) {
      const place = placeAt(at);
      if (place) select(place.at, place.at, place.upstream);
    },
  };
}

function marksOf(lines: NonNullable<ReturnType<typeof linesOf>>, node: Rect, { anchor, focus, marked }: Typed, upstream: boolean): Marks {
  const placed = <T extends Point>(box: T): T => ({ ...box, x: box.x + node.x, y: box.y + node.y });
  const boxes = (from: number, to: number) => (from === to ? [] : lines.boxes(from, to).map(placed));
  return {
    caret: { ...placed(lines.caret({ at: focus, upstream })), width: 0 },
    selection: boxes(Math.min(anchor, focus), Math.max(anchor, focus)),
    underline: marked ? boxes(marked.from, marked.to) : [],
  };
}
