import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";

type MenuProps = { style?: CSSProperties; onClose: () => void; children: ReactNode };

export function Menu({ style, onClose, children }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    addEventListener("keydown", closeOnEscape, true);
    return () => removeEventListener("keydown", closeOnEscape, true);
  }, [onClose]);

  return (
    <>
      <div className="menu-outside" onClick={onClose} />
      <div ref={menu} className="menu" style={style} onClick={onClose}>
        {children}
      </div>
    </>
  );
}
