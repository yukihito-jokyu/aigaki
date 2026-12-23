import { useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });

  switch (screen.name) {
    case "files":
      return <FilesScreen onOpen={(fileId) => setScreen({ name: "editor", fileId })} />;
    case "editor":
      return <EditorScreen key={screen.fileId} fileId={screen.fileId} onBack={() => setScreen({ name: "files" })} />;
  }
}
