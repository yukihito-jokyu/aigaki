import { SIZES, type Tool } from "./frames.ts";

const PICTURE = 64;

type FirstScreenProps = { tool: Tool; onChoose: (size: { width: number; height: number }) => void };

export function FirstScreen({ tool, onChoose }: FirstScreenProps) {
  return (
    <div className="first-screen">
      <h2>最初の画面を置く</h2>
      <div className="sizes">
        {SIZES.map(({ name, width, height }) => {
          const scale = PICTURE / Math.max(width, height);
          return (
            <button key={name} type="button" onClick={() => onChoose({ width, height })}>
              <span className="picture" style={{ width: width * scale, height: height * scale }} />
              <b>{name}</b>
              <span>
                {width} × {height}
              </span>
            </button>
          );
        })}
      </div>
      {tool === "frame" && <p>キャンバスをドラッグして、好きな大きさでも置けます。</p>}
    </div>
  );
}
