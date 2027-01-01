import { type MouseEvent, type PointerEvent, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type LaidOut, laidOut, withFonts } from "../../render/layout.ts";
import { loadEngine } from "../../render/load.ts";
import type { Engine } from "../../render/paragraph.ts";
import { textsOf } from "../../render/scene.ts";
import { onCommand, onFilesDropped } from "../../sync/documents.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { dragHandlers } from "../tools/drag.ts";
import { FirstScreen } from "../tools/FirstScreen.tsx";
import { Frames } from "../tools/Frames.tsx";
import { Links } from "../tools/Links.tsx";
import { isEmpty, pageOf, pressOn, type Tool } from "../tools/frames.ts";
import { areaOf, cornerShown, cursorTo, draggedRects, dragInView, handleAt, type Held, holdersOf, isOutOfView, landingOf, layered, newParents, panelDocument, pressAt, pressedAgain, type Rects, release, snapped, stopsAt, withRects } from "../tools/gestures.ts";
import { type Pen, rectsOf, type Step, stepped, type Target, targetOf } from "../tools/pen.ts";
import { PenMarks } from "../tools/PenMarks.tsx";
import { whileDrawing } from "../tools/pencil.ts";
import { type Spot, spotAt } from "../tools/pictures.ts";
import { type Chosen, chosenOf, type Corner, elementAt, outlinesOf, pathAt, piecesOf, type Point, uncovered, unitsIn } from "../tools/selection.ts";
import { type Drawn, drawnElement, droppedInstance, newFrame, type Placed, withDrawn, withoutPlaced, withPlaced } from "../tools/shapes.ts";
import { fitted, rewritePressed, type Writing, writeAt } from "../tools/texts.ts";
import { Unmovable } from "../tools/Unmovable.tsx";
import { reasonFor, type Stuck } from "../tools/unmovable.ts";
import { onEscape } from "./escape.ts";
import { Marks } from "./Marks.tsx";
import { openStage, type Stage } from "./stage.ts";
import { usePen } from "./usePen.ts";
import { usePencil } from "./usePencil.ts";
import { useTyping } from "./useTyping.ts";
import { toDocument, type View } from "./view.ts";
import type { Kept } from "./viewer.ts";
import { followCursor, zoomToRun } from "./zooming.ts";

const cursor = followCursor(document.documentElement);

const UNMOVED: Rects = {};
const DRAWING = "drawing";
const NOTHING: string[] = [];

type CanvasProps = {
  snapshot: { document: LaidOut; revision: number };
  engine: Engine | undefined;
  onEngine: (engine: Engine) => void;
  page?: string;
  covered: boolean;
  tool: Tool;
  selected: string[];
  pen?: Pen;
  linked: boolean;
  edits: Editing;
  drawnPath: Ref<() => Target | undefined>;
  middle: Ref<() => Point | undefined>;
  reveal: Ref<(whole?: string) => void>;
  dropping: Ref<(component: string, at: { clientX: number; clientY: number }) => void>;
  onPlace: (placed: Drawn & { id: string }) => Sent;
  onStep: (step: Step) => Sent | undefined;
  onEdit: (id: string) => void;
  onSelect: (ids: string[]) => void;
  onMove: (ids: string[], dx: number, dy: number, into: { [id: string]: string }) => Sent;
  onFollow: (drawn: Chosen[]) => void;
  onChange: (changes: Rects) => Sent;
  onImages: (received: string, spot: Spot) => void;
  onMenu: (ids: string[], x: number, y: number) => void;
  onWriting: (id: string) => void;
  arriving: Writing[];
  onWrite: (writing: Writing) => void;
  stuck?: Stuck;
  onStuck: (stuck?: Stuck) => void;
  onFree: (frame: string) => void;
};

export function Canvas({ snapshot, engine, onEngine, page: pageId, covered, tool, selected, pen, linked, edits, drawnPath, middle, reveal, dropping, onPlace, onStep, onEdit, onSelect, onMove, onFollow, onChange, onImages, onMenu, onWriting, arriving, onWrite, stuck, onStuck, onFree }: CanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const kept = useRef<Kept>(undefined);
  const [stage, setStage] = useState<Stage>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>();
  const [started, setHeld] = useState<Held & { page: string }>();
  const [placing, setPlacing] = useState<Placed[]>([]);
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
          kept: kept.current,
          onView: (view) => flushSync(() => setView(view)),
          onFailure: setFailed,
        });
        setStage(opened);
        onEngine(engine);
      },
      () => {
        if (!closed) setFailed(true);
      },
    );
    return () => {
      closed = true;
      kept.current = opened?.close() ?? kept.current;
      setStage(undefined);
    };
  }, [attempt]);

  const settled = useMemo(() => laidOut(withRects(withPlaced(snapshot.document, placing), settling), engine), [snapshot, placing, settling, engine]);
  const typing = useTyping(host, engine, settled, pageId, view, edits, arriving, onWrite, covered);
  const written = typing.shown;
  const page = pageOf(written, pageId);
  const pieces = useMemo(() => piecesOf(written, page), [written, page]);
  const held = pressOn(started, covered ? undefined : pageId);
  if (held !== started) setHeld(held);
  const press = useMemo(() => (held && view ? dragInView(held, view) : undefined), [held, view]);
  const pressedUnit = useRef<string>(undefined);
  const zoom = view?.zoom;
  const penning = usePen(pen, { document: written, page: covered ? undefined : page, pieces, selected: tool === "pencil" ? NOTHING : selected, view });
  const pencil = usePencil(pen, { target: penning.target, page, pieces, view, onStep });
  const drawn = useMemo(() => {
    const drawing = press?.kind === "place" && zoom ? drawnElement(press, zoom, pieces) : undefined;
    return drawing && { ...drawing, id: DRAWING };
  }, [press, zoom, pieces]);
  const fit = (rects: Rects) => (engine ? (fitted(engine, written, rects) as Rects) : rects);
  const changedTo = (rects: Rects) => laidOut(withRects(written, fit(rects)), engine);
  const landing = press && landingOf(press, written, pieces);
  const stops = useMemo(() => press && landing && stopsAt(press, landing, written, pieces, changedTo), [pieces, JSON.stringify(landing)]);
  const travel = useMemo(() => (press && zoom ? snapped(press, stops, zoom, written) : undefined), [press, stops, zoom, written]);
  const document = useMemo(() => {
    if (page && drawn) return laidOut(withDrawn(written, page, drawn), engine);
    if (page && penning.step) return laidOut(stepped(written, page, penning.target, penning.step), engine);
    if (page && pencil.step) return whileDrawing(written, page, pencil.step);
    if (!press) return written;
    const known = new Map<Rects, LaidOut>();
    const after = (rects: Rects) => known.get(rects) ?? known.set(rects, changedTo(rects)).get(rects)!;
    return after(draggedRects(press, written, pieces, travel, after));
  }, [press, drawn, penning.step, penning.target, pencil.step, written, page, pieces, travel, engine]);
  const shownPage = pageOf(document, pageId);
  const shown = useMemo(() => (document === written ? pieces : piecesOf(document, shownPage)), [document, written, pieces, shownPage]);
  const path = useMemo(
    () => pen && tool === "pen" && targetOf(document, shown, penning.step?.selected ?? selected, penning.step?.pen ?? pen),
    [document, shown, selected, pen, tool, penning.step],
  );

  const holders = useMemo(() => holdersOf(press, shown), [press, shown]);
  const seen = panelDocument(press, written, document);
  const chosen = useMemo(() => chosenOf(seen, pageOf(seen, pageId), seen === written ? pieces : shown, selected), [seen, pageId, pieces, shown, selected]);

  useLayoutEffect(() => stage?.show({ document }, shownPage), [stage, document, shownPage, engine]);
  useLayoutEffect(() => onFollow(chosen), [chosen]);

  useEffect(() => onEscape(held, window, () => setHeld(undefined)), [!!held]);

  useEffect(() => {
    if (!engine || !page) return;
    withFonts(engine, textsOf(written, page)).then((arrived) => arrived && onEngine(arrived), () => {});
  }, [engine, written, page]);

  const outlines = useMemo(
    () => outlinesOf(document, shown, drawn ? [drawn.id] : path || pencil.step ? [] : selected, tool === "select" && !drawn),
    [document, shown, drawn, path, pencil.step, selected, tool],
  );
  const reason = stuck && reasonFor(document, shown, stuck.ids);
  const settle = (rects: Rects, send: () => Sent | undefined) => {
    const mine = layered(settling, rects);
    setSettling(mine);
    hold(send, () => setSettling((now) => (now === mine ? UNMOVED : now)));
    confirm();
  };
  const place = (drawn: Drawn & { id: string }, send: () => Sent | undefined) => {
    const placed = { page: page!.id, drawn };
    setPlacing((now) => [...now, placed]);
    hold(send, () => setPlacing((now) => withoutPlaced(now, placed)));
    confirm();
  };
  const placeNew = (drawn: Drawn) => {
    const placed = { ...drawn, id: crypto.randomUUID() };
    place(placed, () => onPlace(placed));
  };
  const take = (step: Step) => {
    const send = () => onStep(step);
    if (step.create) place(step.create, send);
    else if (step.edit) settle(rectsOf(penning.target!, step.edit), send);
    else send();
  };

  useImperativeHandle(drawnPath, () => () => penning.target);
  useImperativeHandle(middle, () => () => {
    const { clientWidth, clientHeight } = host.current!;
    return view && toDocument(view, { x: clientWidth / 2, y: clientHeight / 2 });
  });
  useImperativeHandle(reveal, () => (whole) => {
    const [at] = whole === undefined ? [] : outlinesOf(document, piecesOf(uncovered(document, whole), shownPage), [whole], false);
    if (at) stage?.bring(at);
    else if (view && isOutOfView(outlines, view, host.current!)) stage?.fit();
  });
  useImperativeHandle(dropping, () => (component, at) => {
    if (!page || !view || !host.current!.contains(window.document.elementFromPoint(at.clientX, at.clientY))) return;
    placeNew(droppedInstance(written, page, component, pointed(at, view), pieces, engine));
  });
  useEffect(() =>
    onFilesDropped(({ received, x, y }) => {
      if (!page || !view) return;
      const { left, top } = host.current!.getBoundingClientRect();
      onImages(received, spotAt(page, pieces, toDocument(view, { x: x - left, y: y - top })));
    }),
  );

  const onCanvas = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = host.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const pointed = (event: { clientX: number; clientY: number }, view: View) => toDocument(view, onCanvas(event));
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
    if (tool === "pen") return penning.start(onCanvas(event));
    if (tool === "pencil") return pencil.start(onCanvas(event));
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
    if (typing.drag(pointed(event, view))) return;
    if (tool === "pen") return penning.drag(onCanvas(event));
    if (tool === "pencil") return pencil.drag(onCanvas(event));
    if (held) setHeld({ ...held, ...cursorTo(held, onCanvas(event)) });
    else hover(event);
  };
  const hover = (event: PointerEvent) => {
    if (view) setHovered(handleAt(pieces, outlines, pointed(event, view), view.zoom)?.corner);
  };
  const cancel = () => {
    typing.release();
    penning.cancel();
    pencil.cancel();
    setHeld(undefined);
  };
  const finish = (event: PointerEvent) => {
    if (view) typing.drag(pointed(event, view));
    if (typing.release() || !view) return;
    const step = penning.finish(onCanvas(event)) ?? pencil.finish(onCanvas(event));
    if (step) return take(step);
    if (!held) return;
    setHeld(undefined);
    const released = release(dragInView(cursorTo(held, onCanvas(event)), view), view.zoom, written, pieces, changedTo);
    if ("select" in released) onSelect(released.select);
    else if ("move" in released) {
      const { ids, dx, dy } = released.move;
      settle(released.rects, () => onMove(ids, dx, dy, newParents(released.rects)));
    } else if ("resize" in released) settle(fit(released.resize), () => onChange(released.resize));
    else if ("write" in released) write(writeAt(written, page!, pieces, released.write));
    else if (released.place) placeNew(released.place);
    if ("stuck" in released && released.stuck) onStuck({ ids: released.stuck, dropped: onCanvas(event) });
  };

  const editAt = (event: MouseEvent) => {
    if (!view || !page || tool !== "select" || typing.typing || !(window.document.elementFromPoint(event.clientX, event.clientY) instanceof HTMLCanvasElement)) return;
    const at = pointed(event, view);
    const path = pathAt(written, pieces, at, view.zoom, pressedUnit.current);
    if (path) return onEdit(path);
    const writing = rewritePressed(written, page, pieces, at, view.zoom, pressedUnit.current);
    if (!writing) return;
    flushSync(() => write(writing));
    typing.pointAt(at);
  };

  useLayoutEffect(() => {
    if (covered) cancel();
  }, [covered]);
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
      data-file-drop-target
      data-corner={cornerShown(tool, press, hovered)}
      ref={host}
      {...dragHandlers({ start, move, finish, cancel, hover })}
      onMouseDown={(event) => {
        if (typing.typing && event.target instanceof HTMLCanvasElement) event.preventDefault();
        if (view) setHeld((now) => now && { ...now, press: pressedAgain(now.press, pieces, event, view.zoom)! });
      }}
      onContextMenu={openMenu}
      onDoubleClick={editAt}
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
          holders={holders}
        />
      )}
      {linked && shownPage && view && <Links document={document} page={shownPage} view={view} outlines={outlines} />}
      {view && typing.marks && <Marks marks={typing.marks} view={view} />}
      {view && path && <PenMarks target={path} view={view} />}
      {page && isEmpty(page) && !drawn && !path && !pencil.step && (
        <FirstScreen
          tool={tool}
          onChoose={(size) => {
            const frame = { x: 0, y: 0, ...size };
            stage?.fit(frame);
            placeNew(newFrame(frame));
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
      {view && reason && <Unmovable stuck={stuck} reason={reason} view={view} onFree={onFree} onClose={() => onStuck(undefined)} />}
    </div>
  );
}
