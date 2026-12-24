import { type ReactNode, useEffect } from "react";

export function Menu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    addEventListener("keydown", closeOnEscape);
    return () => removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <>
      <div className="menu-outside" onClick={onClose} />
      <div className="menu" onClick={onClose}>
        {children}
      </div>
    </>
  );
}
