import { type ReactNode, useEffect, useState } from "react";
import type { Tool } from "./frames.ts";
import { SHAPES, type Shape } from "./shapes.ts";

const ICONS: { [tool in Tool]: ReactNode } = {
  select: <path d="M6 4l12 8-5.500 1.500L10 19z" />,
  frame: <path d="M8 4v16M16 4v16M4 8h16M4 16h16" />,
  rectangle: <rect x="5" y="5" width="14" height="14" rx="2" />,
  ellipse: <circle cx="12" cy="12" r="7.5" />,
  line: <path d="M5 19L19 5" />,
  polygon: <path d="M12 4l8 5.800-3 9.200H7L4 9.800z" />,
};

export function ToolBar({ tool: current, onChoose }: { tool: Tool; onChoose: (tool: Tool) => void }) {
  const [menu, setMenu] = useState(false);
  const shape = SHAPES.find(({ shape }) => shape === current)?.shape;
  return (
    <div className="tools" role="group" aria-label="ツール">
      <ToolButton name="選択" tool="select" pressed={current === "select"} onClick={() => onChoose("select")} />
      <ToolButton name="フレーム" tool="frame" pressed={current === "frame"} onClick={() => onChoose("frame")} />
      <div className="shapes">
        <ToolButton name="図形" tool={shape ?? "rectangle"} pressed={!!shape} open={menu} onClick={() => setMenu(!menu)} />
        {menu && <ShapeMenu current={shape} onChoose={onChoose} onClose={() => setMenu(false)} />}
      </div>
    </div>
  );
}

type ToolButtonProps = { name: string; tool: Tool; pressed: boolean; open?: boolean; onClick: () => void };

function ToolButton({ name, tool, pressed, open, onClick }: ToolButtonProps) {
  return (
    <button type="button" className="tool" aria-label={name} title={name} aria-pressed={pressed} aria-expanded={open} onClick={onClick}>
      <Icon tool={tool} size={20} />
    </button>
  );
}

function ShapeMenu({ current, onChoose, onClose }: { current?: Shape; onChoose: (shape: Shape) => void; onClose: () => void }) {
  useEffect(() => {
    const closeOnKey = ({ key }: KeyboardEvent) => {
      if (key === "Escape" || SHAPES.some((shape) => shape.key === key.toUpperCase())) onClose();
    };
    window.addEventListener("keydown", closeOnKey);
    return () => window.removeEventListener("keydown", closeOnKey);
  });
  return (
    <>
      <div className="menu-outside" onClick={onClose} />
      <div className="menu" onClick={onClose}>
        {SHAPES.map(({ shape, name, key }) => (
          <button key={shape} type="button" className="row" aria-current={shape === current} onClick={() => onChoose(shape)}>
            <Icon tool={shape} size={16} />
            {name}
            {key && <kbd>{key}</kbd>}
          </button>
        ))}
      </div>
    </>
  );
}

const Icon = ({ tool, size }: { tool: Tool; size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[tool]}
  </svg>
);
