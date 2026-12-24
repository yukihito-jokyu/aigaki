import type { Arrangement } from "../tools/alignment.ts";

const ALIGNMENTS: { label: string; arrangement: Arrangement; icon: string }[] = [
  { label: "左を揃える", arrangement: { axis: "x", to: "start" }, icon: "M5 4v16M8 8h11M8 15h7" },
  { label: "左右の中央を揃える", arrangement: { axis: "x", to: "center" }, icon: "M12 4v16M6 8h12M8 15h8" },
  { label: "右を揃える", arrangement: { axis: "x", to: "end" }, icon: "M19 4v16M5 8h11M9 15h7" },
  { label: "上を揃える", arrangement: { axis: "y", to: "start" }, icon: "M4 5h16M8 8v11M15 8v7" },
  { label: "上下の中央を揃える", arrangement: { axis: "y", to: "center" }, icon: "M4 12h16M8 6v12M15 8v8" },
  { label: "下を揃える", arrangement: { axis: "y", to: "end" }, icon: "M4 19h16M8 5v11M15 9v7" },
];

type ArrangeProps = { movable: number; onArrange: (arrangement: Arrangement) => void };

export function Arrange({ movable, onArrange }: ArrangeProps) {
  return (
    <section>
      <h2>揃える</h2>
      <div className="aligns">
        {ALIGNMENTS.map(({ label, arrangement, icon }) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={() => onArrange(arrangement)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={icon} />
            </svg>
          </button>
        ))}
      </div>
      {movable < 3 ? (
        <p>3個以上を選ぶと、間隔も等しくできます。</p>
      ) : (
        <div className="two">
          <button type="button" className="even" onClick={() => onArrange({ axis: "x", to: "even" })}>
            横に等間隔
          </button>
          <button type="button" className="even" onClick={() => onArrange({ axis: "y", to: "even" })}>
            縦に等間隔
          </button>
        </div>
      )}
    </section>
  );
}
