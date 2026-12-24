import { type CSSProperties, type ReactNode, useEffect } from "react";

type MenuProps = { style?: CSSProperties; onClose: () => void; children: ReactNode };

export function Menu({ style, onClose, children }: MenuProps) {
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
      <div className="menu" style={style} onClick={onClose}>
        {children}
      </div>
    </>
  );
}
