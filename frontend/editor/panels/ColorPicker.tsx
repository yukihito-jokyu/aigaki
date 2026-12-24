import { type CSSProperties, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Hsv, hexFrom, hsvOf, recall } from "./color.ts";
import { isArrow, nudged, placeBeside, pressing, type Spot, spotAt } from "./picker.ts";

type ColorPickerProps = {
  hex?: string;
  drafting: boolean;
  field: RefObject<HTMLElement | null>;
  onPick: (hex: string, onSent: () => void) => void;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
};

export function ColorPicker({ hex = "#ffffff", drafting, field, onPick, onConfirm, onClose, children }: ColorPickerProps) {
  const picker = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(() => hsvOf(hex));
  const [press] = useState(pressing);
  const now = recall(last, hex);
  if (!drafting && now !== last) setLast(now);

  const pick = (next: Hsv) =>
    press.pick((onSent) => {
      setLast(next);
      onPick(hexFrom(next), onSent);
    });
  const { h, s, v } = now;
  const track = { onStart: press.start, onRelease: (key: string) => press.release(key, onConfirm), onEnd: onConfirm };
  const colors = { "--color": hex, "--hue": hexFrom({ h, s: 1, v: 1 }) } as CSSProperties;

  useLayoutEffect(() => {
    const place = () => {
      const { offsetWidth: width, offsetHeight: height, style } = picker.current!;
      const { left, top } = placeBeside(field.current!.getBoundingClientRect(), { width, height }, { width: innerWidth, height: innerHeight });
      style.left = `${left}px`;
      style.top = `${top}px`;
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  });

  useEffect(() => picker.current!.querySelector<HTMLElement>("[role=slider]")!.focus(), []);

  useEffect(() => {
    const covered = () => document.querySelector("dialog[open]");
    const closeOutside = ({ target }: Event) => {
      if (!covered() && !field.current!.contains(target as Node)) onClose();
    };
    const closeOnEscape = ({ key, keyCode }: KeyboardEvent) => {
      if (key !== "Escape" || keyCode === 229 || covered()) return;
      field.current!.querySelector("button")!.focus();
      onClose();
    };
    addEventListener("pointerdown", closeOutside, true);
    addEventListener("keydown", closeOnEscape);
    return () => {
      removeEventListener("pointerdown", closeOutside, true);
      removeEventListener("keydown", closeOnEscape);
    };
  }, [field, onClose]);

  return (
    <div className="picker" role="dialog" aria-label="色を選ぶ" style={colors} ref={picker}>
      <Track
        {...track}
        className="square"
        label="鮮やかさと明るさ"
        value={Math.round(s * 100)}
        text={`鮮やかさ ${Math.round(s * 100)}%、明るさ ${Math.round(v * 100)}%`}
        max={100}
        at={{ x: s, y: 1 - v }}
        onMove={({ x, y }) => pick({ h, s: x, v: 1 - y })}
      />
      <Track
        {...track}
        className="hue"
        label="色合い"
        value={Math.round(h)}
        text={`${Math.round(h)}度`}
        max={360}
        at={{ x: h / 360, y: 0.5 }}
        onMove={({ x }) => pick({ h: x * 360, s, v })}
      />
      {children}
    </div>
  );
}

type TrackProps = {
  className: string;
  label: string;
  value: number;
  text: string;
  max: number;
  at: Spot;
  onStart: (by: string) => void;
  onMove: (to: Spot) => void;
  onRelease: (key: string) => void;
  onEnd: () => void;
};

function Track({ className, label, value, text, max, at, onStart, onMove, onRelease, onEnd }: TrackProps) {
  const follow = ({ clientX, clientY, currentTarget, pointerId }: PointerEvent) => {
    if (currentTarget.hasPointerCapture(pointerId)) onMove(spotAt(clientX, clientY, currentTarget.getBoundingClientRect()));
  };
  return (
    <div
      className={className}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        onStart("pointer");
        follow(event);
      }}
      onPointerMove={(event) => (event.buttons & 1 ? follow(event) : event.currentTarget.releasePointerCapture(event.pointerId))}
      onPointerUp={follow}
      onLostPointerCapture={onEnd}
      onKeyDown={(event) => {
        if (!isArrow(event.key) || event.metaKey) return;
        event.preventDefault();
        if (!event.repeat) onStart(event.key);
        onMove(nudged(at, event.key, 1 / max));
      }}
      onKeyUp={({ key }) => onRelease(key)}
      onBlur={onEnd}
    >
      <i style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} />
    </div>
  );
}
