import { type ReactNode, useState } from "react";
import * as documents from "../sync/documents.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { useLatest } from "../sync/useLatest.ts";
import { type Failure, FailureDialog, NameDialog, type Naming, renaming } from "./Dialogs.tsx";
import { FileCard } from "./FileCard.tsx";
import { FolderList } from "./FolderList.tsx";
import { PlusIcon } from "./icons.tsx";
import { destinations, type File, type Folder, importFailure, opened, type Project, toggled } from "./library.ts";

type FilesScreenProps = {
  folderId?: string;
  closed: string[];
  onFolder: (folderId: string) => void;
  changes: number;
  onChange: () => void;
  onClosed: (closed: string[]) => void;
  onOpen: (file: File) => void;
  onCreate: (folderId: string, name: string) => Promise<void>;
  onSaveAs: (file: File) => void;
  access: ReactNode;
  onAccess: () => void;
};

export function FilesScreen({
  folderId,
  closed,
  onFolder,
  onClosed,
  changes,
  onChange,
  onOpen,
  onCreate,
  onSaveAs,
  access,
  onAccess,
}: FilesScreenProps) {
  const latest = useLatest(documents.library, changes);
  const [naming, setNaming] = useState<Naming>();
  const [failure, setFailure] = useState<Failure>();

  const library = latest.status === "loading" ? undefined : latest.value;
  const projects = library?.projects ?? [];
  const folders = projects.flatMap(({ folders }) => folders ?? []);
  const folder = folders.find(({ id }) => id === folderId) ?? folders[0];
  const files = library?.files?.filter((file) => file.folder === folder?.id) ?? [];

  const change = async (run: Promise<unknown>) => {
    await run;
    onChange();
  };
  const failAs = (title: string) => () => setFailure({ title, reason: "もう一度試してください。" });

  const addProject = () =>
    setNaming({
      title: "プロジェクトを追加",
      action: "追加",
      name: "",
      failed: "プロジェクトを追加できませんでした。",
      save: (name) => change(documents.createProject(name)),
    });
  const addFolder = (project: Project, parent?: Folder) =>
    setNaming({
      title: `「${(parent ?? project).name}」にフォルダを追加`,
      action: "追加",
      name: "",
      failed: "フォルダを追加できませんでした。",
      save: async (name) => {
        await change(documents.createFolder(project.id, parent?.id ?? "", name).then(onFolder));
        onClosed(opened(closed, project.id));
      },
    });
  const rename = (file: File) => setNaming(renaming(file.name, (name) => change(documents.renameFile(file.id, name))));
  const bringIn = async (into: Folder) => {
    const path = await documents.chooseFile();
    if (path) await change(documents.importFile(path, into.id));
  };

  return (
    <div className="files">
      <FolderList
        projects={projects}
        closed={closed}
        selected={access ? undefined : folder}
        onToggle={({ id }) => onClosed(toggled(closed, id))}
        onSelect={({ id }) => onFolder(id)}
        onAddProject={addProject}
        onAddFolder={addFolder}
        access={!!access}
        onAccess={onAccess}
      />
      {access || (
        <main className="page">
          {latest.status === "failed" && (
            <RefreshFailed message="ファイルの一覧を読み込めませんでした。" onRetry={latest.retry} />
          )}
          {folder && (
            <>
              <header className="page-header">
                <h1>{folder.name}</h1>
                <div>
                  <button
                    type="button"
                    className="button large quiet"
                    onClick={() =>
                      bringIn(folder).catch((error) =>
                        setFailure({ title: "ファイルを取り込めません", reason: `${importFailure(error)}元のファイルはそのまま残っています。` }),
                      )
                    }
                  >
                    Macから取り込む
                  </button>
                  <button type="button" className="button large create" onClick={() => onCreate(folder.id, "無題").catch(failAs("新しいファイルを作れません"))}>
                    <PlusIcon size={19} stroke={2.4} />
                    新規ファイル
                  </button>
                </div>
              </header>
              <div key={folder.id} className="list">
                {files.length > 0 ? (
                  <ul className="cards">
                    {files.map((file) => (
                      <FileCard
                        key={file.id}
                        file={file}
                        destinations={destinations(library!, file)}
                        onOpen={() => onOpen(file)}
                        onRename={() => rename(file)}
                        onSaveAs={() => onSaveAs(file)}
                        onReveal={() => documents.revealFile(file.id).catch(failAs(`「${file.name}」をFinderで表示できません`))}
                        onMove={(to) => change(documents.moveFile(file.id, to.id)).catch(failAs(`「${file.name}」を移せません`))}
                      />
                    ))}
                  </ul>
                ) : (
                  <Empty title="まだファイルがありません">「新規ファイル」から作れます。</Empty>
                )}
              </div>
            </>
          )}
          {library && !folder && (
            <Start project={projects[0]} strays={library.files?.length ?? 0} onAddProject={addProject} onAddFolder={addFolder} />
          )}
        </main>
      )}
      {naming && <NameDialog {...naming} onClose={() => setNaming(undefined)} />}
      {failure && <FailureDialog {...failure} onClose={() => setFailure(undefined)} />}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      <span>{children}</span>
    </div>
  );
}

type StartProps = { project?: Project; strays: number; onAddProject: () => void; onAddFolder: (project: Project) => void };

function Start({ project, strays, onAddProject, onAddFolder }: StartProps) {
  return (
    <div className="list">
      <div className="start">
        <Empty title={project ? "まだフォルダがありません" : "まだプロジェクトがありません"}>
          {project ? "ファイルは、フォルダの中に作ります。" : "プロジェクトを追加し、その中にフォルダを作ると、ファイルを作れます。"}
        </Empty>
        {strays > 0 && <p>置き場所のわからないファイルが {strays} 個あります。フォルダを作ると、その中に入ります。</p>}
        <button type="button" className="button large create" onClick={() => (project ? onAddFolder(project) : onAddProject())}>
          <PlusIcon size={19} stroke={2.4} />
          {project ? "フォルダを追加" : "プロジェクトを追加"}
        </button>
      </div>
    </div>
  );
}
