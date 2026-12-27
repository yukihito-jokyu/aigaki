import { type MouseEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Snapshot } from "../../render/document.ts";
import type { Engine } from "../../render/paragraph.ts";
import { loadEngine } from "../../render/load.ts";
import { textsOf } from "../../render/scene.ts";
import { onCommand } from "../../sync/documents.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { type Place, placeOf } from "../panels/following.ts";
import { stopsOf } from "../tools/alignment.ts";
import { FirstScreen } from "../tools/FirstScreen.tsx";
import { Frames } from "../tools/Frames.tsx";
import { isEmpty, pageOf, pressOn, type Tool } from "../tools/frames.ts";
import { areaOf, cursorTo, draggedRects, dragInView, handleAt, type Held, holdersAfter, layered, newParents, panelFollows, pressAt, pressedAgain, type Rects, release, snapped, withRects } from "../tools/gestures.ts";
import { chosenOf, type Corner, elementAt, outlinesOf, piecesOf, type Point, unitsIn } from "../tools/selection.ts";
import { type Drawn, drawnElement, newFrame, withDrawn } from "../tools/shapes.ts";
import { fitted, rewritePressed, type Writing, writeAt } from "../tools/texts.ts";
import { onEscape } from "./escape.ts";
import { Marks } from "./Marks.tsx";
import { openStage, type Stage } from "./stage.ts";
import { useTyping } from "./useTyping.ts";
import { toDocument, type View } from "./view.ts";
import { followCursor, zoomToRun } from "./zooming.ts";

const cursor = followCursor(document.documentElement);

const UNMOVED: Rects = {};
const DRAWING = "drawing";

type CanvasProps = {
  snapshot: Snapshot;
  page?: string;
  covered: boolean;
  tool: Tool;
  selected: string[];
  edits: Editing;
  onPlace: (placed: Drawn & { id: string }) => Promise<void>;
  onSelect: (ids: string[]) => void;
  onMove: (ids: string[], dx: number, dy: number, into: { [id: string]: string }) => Sent;
  onFollow: (place?: Place) => void;
  onChange: (changes: Rects) => Sent;
  onMenu: (ids: string[], x: number, y: number) => void;
  onWriting: (id: string) => void;
  arriving: Writing[];
  onWrite: (writing: Writing) => void;
};

export function Canvas({ snapshot, page: pageId, covered, tool, selected, edits, onPlace, onSelect, onMove, onFollow, onChange, onMenu, onWriting, arriving, onWrite }: CanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [engine, setEngine] = useState<Engine>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>();
  const [started, setHeld] = useState<Held & { page: string }>();
  const [placing, setPlacing] = useState<Drawn & { id: string }>();
  const [settling, setSettling] = useState(UNMOVED);
  const [{ hold, confirm }] = useState(() => edits.draft());
  const [hovered, setHovered] = useState<Corner>();

  useEffect(() => {
    let opened: Stage | undefined;
    let closed = false;
    loadEngine().then(
      (engine) => {
        if (closed) return;
        opened = openStage(host.current!, engine, {
          onView: (view) => flushSync(() => setView(view)),
          onFailure: setFailed,
        });
        setStage(opened);
        setEngine(engine);
      },
      () => {
        if (!closed) setFailed(true);
      },
    );
    return () => {
      closed = true;
      opened?.close();
      setStage(undefined);
    };
  }, [attempt]);

  const settled = useMemo(() => withRects(snapshot.document, settling), [snapshot, settling]);
  const typing = useTyping(host, engine, settled, pageId, view, edits, arriving, onWrite);
  const written = typing.shown;
  const page = pageOf(written, pageId);
  const pieces = useMemo(() => piecesOf(written, page), [written, page]);
  const held = pressOn(started, pageId);
  if (held !== started) setHeld(held);
  const press = useMemo(() => (held && view ? dragInView(held, view) : undefined), [held, view]);
  const pressedUnit = useRef<string>(undefined);
  const zoom = view?.zoom;
  const drawn = useMemo(() => {
    const drawing = press?.kind === "place" && zoom ? drawnElement(press, zoom, pieces) : undefined;
    return drawing ? { ...drawing, id: DRAWING } : placing;
  }, [press, zoom, placing, pieces]);
  const fit = (rects: Rects) => (engine ? (fitted(engine, written, rects) as Rects) : rects);
  const carried = press?.kind === "move" ? press.ids : undefined;
  const into = carried ? holdersAfter(press!, written, pieces) : [];
  const stops = useMemo(() => carried && stopsOf(pieces, carried, into), [pieces, carried, into.join()]);
  const travel = useMemo(() => (press && zoom ? snapped(press, stops, zoom) : undefined), [press, stops, zoom]);
  const document = useMemo(() => {
    if (page && drawn) return withDrawn(written, page, drawn);
    if (!press) return written;
    const rects = draggedRects(press, written, pieces, travel);
    return withRects(written, press.kind === "resize" ? fit(rects) : rects);
  }, [press, drawn, written, page, pieces, travel]);
  const shownPage = pageOf(document, pageId);
  const shown = useMemo(() => (document === written ? pieces : piecesOf(document, shownPage)), [document, written, pieces, shownPage]);

  const follows = panelFollows(press, settling);
  const moved = useMemo(() => (follows ? placeOf(chosenOf(document, shownPage, shown, selected)) : undefined), [follows, document, shownPage, shown, selected]);

  useLayoutEffect(() => stage?.show({ ...snapshot, document }, shownPage), [stage, document, shownPage, engine]);
  useLayoutEffect(() => onFollow(moved), [moved]);

  const pressing = !!held;
  useEffect(() => (pressing ? onEscape(window, () => setHeld(undefined)) : undefined), [pressing]);

  useEffect(() => {
    if (!engine || !page) return;
    engine.fonts.prepare(textsOf(written, page)).then((arrived) => arrived && setEngine({ ...engine }), () => {});
  }, [engine, written, page]);

  useEffect(() => setPlacing(undefined), [snapshot.revision, pageId]);

  const outlines = useMemo(
    () => outlinesOf(document, shown, drawn ? [drawn.id] : selected, tool === "select" && !drawn),
    [document, shown, drawn, selected, tool],
  );
  const settle = (rects: Rects, send: () => Sent) => {
    const mine = layered(settling, rects);
    setSettling(mine);
    hold(send, () => setSettling((now) => (now === mine ? UNMOVED : now)));
    confirm();
  };
  const place = (drawn: Drawn) => {
    const placed = { ...drawn, id: crypto.randomUUID() };
    setPlacing(placed);
    onPlace(placed).catch(() => setPlacing(undefined));
  };

  const onCanvas = (event: MouseEvent): Point => {
    const { left, top } = host.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const pointed = (event: MouseEvent, view: View) => toDocument(view, onCanvas(event));
  const write = (writing: Writing) => {
    onWriting(writing.id);
    typing.start(writing);
  };
  const start = (event: PointerEvent) => {
    if (!page || !view || event.button !== 0 || event.ctrlKey || !(event.target instanceof HTMLCanvasElement)) return;
    host.current!.setPointerCapture(event.pointerId);
    const at = pointed(event, view);
    if (typing.press(at, event.shiftKey)) return;
    typing.finish();
    pressedUnit.current = elementAt(pieces, at, view.zoom, unitsIn(pieces, selected));
    const next = pressAt(tool, at, pieces, selected, event.shiftKey, handleAt(pieces, outlines, at, view.zoom), view.zoom);
    setHeld({ press: next, cursor: onCanvas(event), page: page.id });
    if (next.kind === "move") onSelect(next.ids);
  };
  const openMenu = (event: MouseEvent) => {
    event.preventDefault();
    if (!view || press || !(event.target instanceof HTMLCanvasElement)) return;
    const pressed = pressAt("select", pointed(event, view), pieces, selected, false, undefined, view.zoom);
    if (pressed.kind === "move") onMenu(pressed.ids, event.clientX, event.clientY);
  };
  const move = (event: PointerEvent) => {
    if (!view) return;
    const at = pointed(event, view);
    if (typing.drag(at, (event.buttons & 1) === 1)) return;
    if (held) setHeld({ ...held, ...cursorTo(held, onCanvas(event)) });
    else setHovered(handleAt(pieces, outlines, at, view.zoom)?.corner);
  };
  const finish = (event: PointerEvent) => {
    if (typing.release() || !held || !view) return;
    setHeld(undefined);
    const released = release(dragInView(cursorTo(held, onCanvas(event)), view), view.zoom, written, pieces);
    if ("select" in released) onSelect(released.select);
    else if ("move" in released) {
      const { ids, dx, dy } = released.move;
      settle(released.rects, () => onMove(ids, dx, dy, newParents(released.rects)));
    } else if ("resize" in released) settle(fit(released.resize), () => onChange(released.resize));
    else if ("write" in released) write(writeAt(written, page!, pieces, released.write));
    else if (released.place) place(released.place);
  };

  const rewriteAt = (event: MouseEvent) => {
    if (!view || !page || tool !== "select" || typing.typing || !(event.target instanceof HTMLCanvasElement)) return;
    const at = pointed(event, view);
    const writing = rewritePressed(written, page, pieces, at, view.zoom, pressedUnit.current);
    if (!writing) return;
    flushSync(() => write(writing));
    typing.pointAt(at);
  };

  useEffect(() =>
    onCommand((command) => {
      const zoom = zoomToRun(command, covered);
      if (zoom === "actualSize") stage?.actualSize();
      else if (zoom) stage?.zoomStep(zoom, cursor());
    }),
  );

  return (
    <div
      className="canvas"
      data-tool={tool}
      data-corner={press?.kind === "resize" ? press.corner : hovered}
      ref={host}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => {
        typing.release();
        setHeld(undefined);
      }}
      onMouseDown={(event) => {
        if (typing.typing && event.target instanceof HTMLCanvasElement) event.preventDefault();
        if (held && view) setHeld({ ...held, press: pressedAgain(held.press, pieces, event, view.zoom)! });
      }}
      onContextMenu={openMenu}
      onDoubleClick={rewriteAt}
    >
      {failed && (
        <RefreshFailed message="キャンバスを表示できませんでした。" onRetry={() => setAttempt(attempt + 1)} />
      )}
      {shownPage && view && (
        <Frames
          document={document}
          page={shownPage}
          view={view}
          outlines={outlines}
          area={press?.kind === "area" ? areaOf(press) : undefined}
          guides={travel?.guides ?? []}
        />
      )}
      {view && typing.marks && <Marks marks={typing.marks} view={view} />}
      {page && isEmpty(page) && !drawn && (
        <FirstScreen
          tool={tool}
          onChoose={(size) => {
            const frame = { x: 0, y: 0, ...size };
            stage?.fit(frame);
            place(newFrame(frame));
          }}
        />
      )}
      {view && (
        <div className="zoom">
          <span>{Math.round(view.zoom * 100)}%</span>
          <button type="button" onClick={() => stage?.actualSize()}>
            等倍
          </button>
          <button type="button" onClick={() => stage?.fit()}>
            全体
          </button>
        </div>
      )}
    </div>
  );
}
