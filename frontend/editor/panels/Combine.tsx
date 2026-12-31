import type { ReactNode } from "react";
import type { Combining } from "../../render/combine.ts";
import type { Combinable } from "./sections.ts";

const WAYS: { how: Combining; label: string; icon: ReactNode }[] = [
  { how: "unite", label: "結合", icon: <path d="M12 6.8a6 6 0 100 10.4 6 6 0 100-10.4z" fill="currentColor" /> },
  {
    how: "subtract",
    label: "型抜き",
    icon: (
      <>
        <circle cx="9" cy="12" r="6" fill="currentColor" />
        <circle cx="15" cy="12" r="6" fill="var(--bg-soft)" />
      </>
    ),
  },
  {
    how: "intersect",
    label: "交差",
    icon: (
      <>
        <circle cx="9" cy="12" r="6" />
        <circle cx="15" cy="12" r="6" />
        <path d="M12 6.8a6 6 0 010 10.4 6 6 0 010-10.4z" fill="currentColor" />
      </>
    ),
  },
  { how: "exclude", label: "除外", icon: <path fillRule="evenodd" d="M3 12a6 6 0 1012 0 6 6 0 10-12 0zM9 12a6 6 0 1012 0 6 6 0 10-12 0z" fill="currentColor" /> },
];

export type Combine = { onCombine: (how: Combining) => void; onSeparate: (id: string) => void };

export function CombineFields({ separates, refused, onCombine, onSeparate }: Combinable & Combine) {
  return (
    <section>
      <h2>形を合わせる</h2>
      {separates ? (
        <button type="button" className="button quiet" onClick={() => onSeparate(separates)}>
          元の2つに戻す
        </button>
      ) : (
        <div className="ways">
          {WAYS.map(({ how, label, icon }) => (
            <button key={how} type="button" disabled={!!refused} onClick={() => onCombine(how)}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {icon}
              </svg>
              {label}
            </button>
          ))}
        </div>
      )}
      {refused && <p>{refused}</p>}
    </section>
  );
}
