import { useEffect, useRef, useState } from "react";
import type { Size } from "../editor/canvas/view.ts";
import type { Snapshot } from "../render/document.ts";
import { laidOutWithFonts, opened } from "../render/layout.ts";
import { loadEngine } from "../render/load.ts";
import type { Engine } from "../render/paragraph.ts";
import { endsPreview } from "../sync/commands.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { begun, type Playing, reloaded, restarted, unlessReplaced } from "./playing.ts";
import { Stage } from "./Stage.tsx";
import { firstOf } from "./screens.ts";

type PreviewScreenProps = { latest: Snapshot; start: string; covered: boolean; onEnd: () => void };

export function PreviewScreen({ latest, start, covered, onEnd }: PreviewScreenProps) {
  const area = useRef<HTMLElement>(null);
  const [wanted, setWanted] = useState(latest);
  const [engine, setEngine] = useState<Engine>();
  const [playing, setPlaying] = useState<Playing>();
  const [room, setRoom] = useState<Size>();
  const [attempt, setAttempt] = useState(0);
  const [unready, setUnready] = useState(false);
  const [lost, setLost] = useState<{ [layer: number]: boolean }>({});
  const failed = unready || playing?.layers.some((_, layer) => lost[layer]);
  const step = (next: (now: Playing) => Playing) => setPlaying((now) => now && next(now));

  useEffect(() => {
    const prepare = async () => {
      const engine = await loadEngine();
      return { engine, document: opened(await laidOutWithFonts(engine, wanted.document, true)) };
    };
    return unlessReplaced(
      prepare(),
      ({ engine, document }) => {
        const first = firstOf(document);
        if (first === undefined) return onEnd();
        setUnready(false);
        setEngine(engine);
        setPlaying((now) => reloaded(now ?? begun(document, start), document, first));
      },
      () => setUnready(true),
    );
  }, [wanted, attempt]);

  useEffect(() => {
    const { current } = area;
    const observer = new ResizeObserver(() => setRoom({ width: current!.clientWidth, height: current!.clientHeight }));
    observer.observe(current!);
    return () => observer.disconnect();
  }, []);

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
        {engine && playing && room && <Stage key={attempt} engine={engine} playing={playing} room={room} area={area} step={step} onFailure={(layer, failed) => setLost((now) => (now[layer] === failed ? now : { ...now, [layer]: failed }))} />}
      </main>
    </div>
  );
}
