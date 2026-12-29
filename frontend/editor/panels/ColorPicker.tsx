import { type CSSProperties, type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Color } from "../../render/document.ts";
import { dragHandlers } from "../tools/drag.ts";
import { type Hsv, hexFrom, hsvOf, recall } from "./color.ts";
import { isArrow, nudged, pressing, type Spot, spotAt } from "./picker.ts";
import { useBeside } from "./useBeside.ts";
import { hexOf } from "./values.ts";
import type { Binding } from "./variables.ts";

type ColorPickerProps = {
  hex?: string;
  drafting: boolean;
  field: RefObject<HTMLElement | null>;
  binding?: Binding<Color>;
  onPick: (hex: string, onSent: () => void) => void;
  onConfirm: () => void;
  onClose: () => void;
  onName?: () => void;
  children: ReactNode;
};

export function ColorPicker({ hex = "#ffffff", drafting, field, binding, onPick, onConfirm, onClose, onName, children }: ColorPickerProps) {
  const picker = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(() => hsvOf(hex));
  const [press] = useState(pressing);
  const [choosing, setChoosing] = useState(binding?.bound !== undefined);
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

  useBeside(picker, field);

  useEffect(() => {
    const first = (wanted: string) => picker.current!.querySelector<HTMLElement>(wanted);
    (first("[role=slider]") ?? first(".variable[aria-pressed=true]") ?? first("button"))!.focus();
  }, []);

  useEffect(() => {
    const covered = () => document.querySelector("dialog[open]");
    const closeOutside = ({ target }: Event) => {
      if (!covered() && !field.current!.contains(target as Node)) onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.keyCode === 229 || covered()) return;
      event.preventDefault();
      field.current!.querySelector("button")!.focus();
      onClose();
    };
    addEventListener("pointerdown", closeOutside, true);
    addEventListener("keydown", closeOnEscape, true);
    return () => {
      removeEventListener("pointerdown", closeOutside, true);
      removeEventListener("keydown", closeOnEscape, true);
    };
  }, [field, onClose]);

  const direct = (
    <>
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
      {onName && (
        <button type="button" className="button quiet" tabIndex={0} onClick={onName}>
          この色を変数にする
        </button>
      )}
    </>
  );

  return (
    <div className="picker" role="dialog" aria-label="色を選ぶ" style={colors} ref={picker}>
      {binding && (
        <div className="segments" role="group" aria-label="色の決め方">
          <button type="button" tabIndex={0} aria-pressed={choosing} onClick={() => setChoosing(true)}>
            変数から選ぶ
          </button>
          <button type="button" tabIndex={0} aria-pressed={!choosing} onClick={() => setChoosing(false)}>
            色を直接選ぶ
          </button>
        </div>
      )}
      {binding && choosing ? <VariableRows {...binding} onFree={() => (binding.onFree(), setChoosing(false))} /> : direct}
    </div>
  );
}

export function VariableRows({ variables, bound, onAssign, onFree }: Binding<Color>) {
  return (
    <>
      <div className="variable-rows">
        {variables.map(({ id, name, value }) => (
          <button key={id} type="button" className="row variable" tabIndex={0} aria-pressed={id === bound} onClick={() => id !== bound && onAssign(id)}>
            <span className="swatch" style={{ background: hexOf(value) }} />
            <span className="name">{name}</span>
          </button>
        ))}
        {variables.length === 0 && <p>色の変数がありません。左の「変数」のタブの「＋」か、「色を直接選ぶ」の「この色を変数にする」で作れます。</p>}
      </div>
      {bound !== undefined && (
        <button type="button" className="row free" tabIndex={0} onClick={onFree}>
          変数から外す（今の色を残す）
        </button>
      )}
    </>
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
  const start = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    onStart("pointer");
    follow(event);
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
      {...dragHandlers({ start, move: follow, finish: follow, cancel: () => {} })}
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
