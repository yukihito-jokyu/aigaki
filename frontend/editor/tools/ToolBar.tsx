import type { Tool } from "./frames.ts";

const TOOLS: { tool: Tool; name: string; path: string }[] = [
  { tool: "select", name: "選択", path: "M6 4l12 8-5.500 1.500L10 19z" },
  { tool: "frame", name: "フレーム", path: "M8 4v16M16 4v16M4 8h16M4 16h16" },
];

export function ToolBar({ tool: current, onChoose, onImage }: { tool: Tool; onChoose: (tool: Tool) => void; onImage: () => void }) {
  return (
    <div className="tools" role="group" aria-label="ツール">
      {TOOLS.map(({ tool, name, path }) => (
        <button key={tool} type="button" aria-label={name} title={name} aria-pressed={tool === current} onClick={() => onChoose(tool)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={path} />
          </svg>
        </button>
      ))}
      <button type="button" aria-label="画像" title="画像" onClick={onImage}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="2.500" />
          <circle cx="9" cy="10" r="1.500" />
          <path d="M5 17l5-4 3 2 3-3 4 4" />
        </svg>
      </button>
    </div>
  );
}
