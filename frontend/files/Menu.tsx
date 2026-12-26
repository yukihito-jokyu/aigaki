import { type ReactNode, useEffect, useRef } from "react";

export function Menu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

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
      <div ref={menu} className="menu" onClick={onClose}>
        {children}
      </div>
    </>
  );
}
