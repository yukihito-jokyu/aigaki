import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Size, View } from "../editor/canvas/view.ts";
import type { Snapshot } from "../render/document.ts";
import { laidOutWithFonts, opened } from "../render/layout.ts";
import { loadEngine } from "../render/load.ts";
import { openSurface, type Surface } from "../render/surface.ts";
import { endsPreview } from "../sync/commands.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { arrived, begun, drew, isWaiting, motionOf, type Playing, pressed, released, reloaded, restarted, unlessReplaced, wheeled, whenSlow } from "./playing.ts";
import { clickAt, firstOf, placed, screenOf, scrolledTo, scrollersAt } from "./screens.ts";

type PreviewScreenProps = { latest: Snapshot; start: string; covered: boolean; onEnd: () => void };

export function PreviewScreen({ latest, start, covered, onEnd }: PreviewScreenProps) {
  const area = useRef<HTMLElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>(undefined);
  const [wanted, setWanted] = useState(latest);
  const [playing, setPlaying] = useState<Playing>();
  const [surface, setSurface] = useState<Surface>();
  const [room, setRoom] = useState<Size>();
  const [oldSize, setOldSize] = useState<Size>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const step = (next: (now: Playing) => Playing) => setPlaying((now) => now && next(now));

  useEffect(() => {
    let made: Surface | undefined;
    const leave = unlessReplaced(
      loadEngine(),
      (engine) => {
        made = openSurface(live.current!, engine, { view: () => view.current, onFailure: setFailed, onReady: ([screen]) => screen && step((now) => drew(now, screen.id)) });
        setSurface(made);
      },
      () => setFailed(true),
    );
    return () => {
      leave();
      made?.close();
      setSurface(undefined);
    };
  }, [attempt]);

  useEffect(() => {
    const prepare = async () => opened(await laidOutWithFonts(await loadEngine(), wanted.document, true));
    return unlessReplaced(
      prepare(),
      (document) => {
        const first = firstOf(document);
        if (first === undefined) onEnd();
        else setPlaying((now) => reloaded(now ?? begun(document, start), document, first));
      },
      () => setFailed(true),
    );
  }, [wanted, attempt]);

  useEffect(() => {
    const { current } = area;
    const observer = new ResizeObserver(() => setRoom({ width: current!.clientWidth, height: current!.clientHeight }));
    observer.observe(current!);
    return () => observer.disconnect();
  }, []);

  const document = playing?.document;
  const screen = useMemo(() => document && screenOf(document, playing!.screen), [document, playing?.screen]);
  const shown = useMemo(() => screen && scrolledTo(document!, screen, playing!.scrolled), [screen, playing?.scrolled]);
  const move = playing?.move;
  const waiting = !playing || isWaiting(playing);
  const place = screen && room && placed(screen, room, move && oldSize);
  const zoom = place?.zoom ?? 1;

  useLayoutEffect(() => {
    if (!surface || !shown || !place) return;
    view.current = { x: shown.x, y: shown.y, zoom };
    surface.show([shown]);
    surface.redraw();
  }, [surface, shown, place?.zoom]);

  useLayoutEffect(() => {
    if (!move || waiting) return;
    const { old, next, timing } = motionOf(move);
    const leaving = still.current!.parentElement!.animate(old, timing);
    const coming = live.current!.parentElement!.animate(next, timing);
    coming.onfinish = () => step((now) => arrived(now, move));
    return () => {
      leaving.cancel();
      coming.cancel();
    };
  }, [move, waiting]);

  useEffect(() => {
    if (playing && waiting) return whenSlow(() => step((now) => drew(now, now.screen)));
  }, [playing?.screen, waiting]);

  const at = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const { left, top } = live.current!.getBoundingClientRect();
    return { x: screen!.x + (clientX - left) / zoom, y: screen!.y + (clientY - top) / zoom };
  };
  const pressedAt = (event: MouseEvent) => clickAt(document!, shown!, at(event), zoom);
  const freeze = () => {
    const [copy, { canvas, draw }] = [still.current!, surface!];
    // WebGL の絵は、描いたのと同じ処理の中でしか写せない。
    draw();
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext("2d")!.drawImage(canvas, 0, 0);
    setOldSize(place!.size);
  };
  const press = (event: MouseEvent) => {
    const id = playing && pressedAt(event);
    step((now) => pressed(now, id));
  };
  const release = (event: MouseEvent) => {
    if (!playing || !surface) return;
    const id = pressedAt(event);
    if (released(playing, id) !== playing) freeze();
    step((now) => released(now, id));
  };

  useEffect(() => {
    const { current } = area;
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      if (!screen) return;
      const pointed = at(event);
      step((now) => wheeled(now, event, zoom, (direction) => scrollersAt(document!, screen, now.scrolled, pointed, direction)));
    };
    current!.addEventListener("wheel", scroll, { passive: false });
    return () => current!.removeEventListener("wheel", scroll);
  });

  useEffect(() => {
    const end = (event: KeyboardEvent) => {
      if (covered || !endsPreview(event)) return;
      event.preventDefault();
      onEnd();
    };
    window.addEventListener("keydown", end);
    return () => window.removeEventListener("keydown", end);
  });

  return (
    <div className="preview">
      <header className="header">
        <h1 className="side">プレビュー</h1>
        <div className="news" role="status">
          {latest.revision !== wanted.revision && (
            <>
              AIがデザインを更新しました
              <button type="button" className="button quiet" onClick={() => setWanted(latest)}>
                読み込む
              </button>
            </>
          )}
        </div>
        <div className="side">
          <button type="button" className="button quiet" onClick={() => step(restarted)}>
            最初から
          </button>
          <button type="button" className="button quiet" onClick={onEnd}>
            終了
          </button>
        </div>
      </header>
      <main className="editor" aria-label="プレビューの画面" ref={area} onContextMenu={(event) => event.preventDefault()}>
        {failed && <RefreshFailed message="プレビューを表示できませんでした。" onRetry={() => setAttempt(attempt + 1)} />}
        <div className="screens" style={place?.frame} onPointerDown={press} onClick={release}>
          <div className="screen" hidden={!move}>
            <canvas ref={still} style={oldSize} />
          </div>
          <div className="screen" style={{ visibility: waiting ? "hidden" : undefined }}>
            <div ref={live} style={place?.size} />
          </div>
        </div>
      </main>
    </div>
  );
}
