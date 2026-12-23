import { useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });

  return (
    <div className="window">
      <div className="titlebar" />
      {screen.name === "files" ? (
        <FilesScreen onOpen={(fileId) => setScreen({ name: "editor", fileId })} />
      ) : (
        <EditorScreen key={screen.fileId} fileId={screen.fileId} onBack={() => setScreen({ name: "files" })} />
      )}
    </div>
  );
}
