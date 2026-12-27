import type { ReactNode } from "react";
import type { Box } from "./grab.ts";

export function Ghost({ at, children }: { at: Box; children: ReactNode }) {
  return (
    <div className="ghost" style={at} aria-hidden="true">
      {children}
    </div>
  );
}
