import type { Tool } from "./frames.ts";

const TOOLS: { tool: Tool; name: string; path: string }[] = [
  { tool: "select", name: "選択", path: "M6 4l12 8-5.500 1.500L10 19z" },
  { tool: "frame", name: "フレーム", path: "M8 4v16M16 4v16M4 8h16M4 16h16" },
  { tool: "text", name: "文字", path: "M6 8V5h12v3M12 5v14M9.500 19h5" },
];

export function ToolBar({ tool: current, onChoose }: { tool: Tool; onChoose: (tool: Tool) => void }) {
  return (
    <div className="tools" role="group" aria-label="ツール">
      {TOOLS.map(({ tool, name, path }) => (
        <button key={tool} type="button" aria-label={name} title={name} aria-pressed={tool === current} onClick={() => onChoose(tool)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={path} />
          </svg>
        </button>
      ))}
    </div>
  );
}
