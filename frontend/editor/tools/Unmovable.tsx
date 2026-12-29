import { useEffect, useLayoutEffect, useRef } from "react";
import { WarningIcon } from "../../files/icons.tsx";
import type { View } from "../canvas/view.ts";
import { fading, labelAt, type Reason, type Stuck } from "./unmovable.ts";

type UnmovableProps = { stuck: Stuck; reason: Reason; view: View; onFree: (frame: string) => void; onClose: () => void };

export function Unmovable({ stuck, reason: { frame, name, box }, view, onFree, onClose }: UnmovableProps) {
  const label = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const { offsetWidth, offsetHeight, parentElement, style } = label.current!;
      const seen = { left: (box.x - view.x) * view.zoom, top: (box.y - view.y) * view.zoom, width: box.width * view.zoom, height: box.height * view.zoom };
      const at = labelAt(seen, { width: offsetWidth, height: offsetHeight }, { width: parentElement!.clientWidth, height: parentElement!.clientHeight }, stuck.dropped);
      style.left = `${at.left}px`;
      style.top = `${at.top}px`;
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  });
  useEffect(() => {
    const { wait, stop } = fading(() => label.current!.matches(":is(:hover, :focus-within)"), onClose);
    const press = ({ target }: Event) => {
      if (!label.current!.contains(target as Node)) onClose();
    };
    addEventListener("pointermove", wait);
    addEventListener("pointerdown", press, true);
    return () => {
      stop();
      removeEventListener("pointermove", wait);
      removeEventListener("pointerdown", press, true);
    };
  }, [stuck]);
  return (
    <div ref={label} className="unmovable">
      <p role="alert">
        <WarningIcon />
        「<bdi>{name}</bdi>」の自動配置で並んでいるため、動かせません。
      </p>
      <button type="button" className="button" onClick={() => onFree(frame)}>
        自動配置を解除
      </button>
    </div>
  );
}
