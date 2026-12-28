import { type ReactNode, useEffect, useState } from "react";
import type { Tool } from "./frames.ts";
import { SHAPES, type Shape, shapeShown } from "./shapes.ts";

const ICONS: { [tool in Tool]: ReactNode } = {
  select: <path d="M6 4l12 8-5.500 1.500L10 19z" />,
  frame: <path d="M8 4v16M16 4v16M4 8h16M4 16h16" />,
  rectangle: <rect x="5" y="5" width="14" height="14" rx="2" />,
  ellipse: <circle cx="12" cy="12" r="7.5" />,
  line: <path d="M5 19L19 5" />,
  polygon: <path d="M12 4l8 5.800-3 9.200H7L4 9.800z" />,
  pen: <path d="M5 19l2-8 7-5 4 4-5 7zM5 19l6-6" />,
  pencil: <path d="M7 14.500L16.500 5l3 3L10 17.500l-4 1zM3 21c3-2.500 5 1 8-.500s4-1.500 7 0" />,
  text: <path d="M6 8V5h12v3M12 5v14M9.500 19h5" />,
};

export function ToolBar({ tool: current, onChoose, onImage }: { tool: Tool; onChoose: (tool: Tool) => void; onImage: () => void }) {
  const [menu, setMenu] = useState(false);
  const shape = shapeShown(current);
  return (
    <div className="tools" role="group" aria-label="ツール">
      <ToolButton name="選択" tool="select" pressed={current === "select"} onClick={() => onChoose("select")} />
      <ToolButton name="フレーム" tool="frame" pressed={current === "frame"} onClick={() => onChoose("frame")} />
      <div className="shapes">
        <ToolButton name="図形" tool={shape} pressed={shape === current} open={menu} onClick={() => setMenu(!menu)} />
        {menu && <ShapeMenu current={current} onChoose={onChoose} onClose={() => setMenu(false)} />}
      </div>
      <ToolButton name="ペン" tool="pen" pressed={current === "pen"} onClick={() => onChoose("pen")} />
      <ToolButton name="鉛筆" tool="pencil" pressed={current === "pencil"} onClick={() => onChoose("pencil")} />
      <ToolButton name="文字" tool="text" pressed={current === "text"} onClick={() => onChoose("text")} />
      <button type="button" className="tool" aria-label="画像" title="画像" onClick={onImage}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="2.500" />
          <circle cx="9" cy="10" r="1.500" />
          <path d="M5 17l5-4 3 2 3-3 4 4" />
        </svg>
      </button>
    </div>
  );
}

type ToolButtonProps = { name: string; tool: Tool; pressed: boolean; open?: boolean; onClick: () => void };

function ToolButton({ name, tool, pressed, open, onClick }: ToolButtonProps) {
  return (
    <button type="button" className="tool" aria-label={name} title={name} aria-pressed={pressed} aria-expanded={open} onClick={onClick}>
      <ToolIcon tool={tool} size={20} />
    </button>
  );
}

export function ShapeMenu({ current, onChoose, onClose }: { current: Tool; onChoose: (shape: Shape) => void; onClose: () => void }) {
  useEffect(() => {
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
      if (event.key === "Escape" || SHAPES.some((shape) => shape.key === event.key.toUpperCase())) onClose();
    };
    window.addEventListener("keydown", closeOnKey, true);
    return () => window.removeEventListener("keydown", closeOnKey, true);
  });
  return (
    <>
      <div className="menu-outside" onClick={onClose} />
      <div className="menu" onClick={onClose}>
        {SHAPES.map(({ shape, name, key }) => (
          <button key={shape} type="button" className="row" aria-current={shape === current} onClick={() => onChoose(shape)}>
            <ToolIcon tool={shape} size={16} />
            {name}
            {key && <kbd>{key}</kbd>}
          </button>
        ))}
      </div>
    </>
  );
}

export const ToolIcon = ({ tool, size }: { tool: Tool; size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[tool]}
  </svg>
);
