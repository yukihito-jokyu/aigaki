import { useState } from "react";
import { DownIcon, FolderIcon, MoreIcon, PlusIcon, RightIcon } from "./icons.tsx";
import type { Folder, Project } from "./library.ts";
import { Menu } from "./Menu.tsx";

type FolderListProps = {
  projects: Project[];
  closed: string[];
  selected?: Folder;
  onToggle: (project: Project) => void;
  onSelect: (folder: Folder) => void;
  onAddProject: () => void;
  onAddFolder: (project: Project, parent?: Folder) => void;
  onRenameProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
  onRenameFolder: (folder: Folder) => void;
  onDeleteFolder: (project: Project, folder: Folder) => void;
  access: boolean;
  onAccess: () => void;
};

export function FolderList({ projects, closed, selected, onToggle, onSelect, onAddProject, onAddFolder, access, onAccess, ...actions }: FolderListProps) {
  return (
    <nav className="sidebar" aria-label="プロジェクト">
      {projects.map((project) => (
        <section key={project.id}>
          <div className="project">
            <button type="button" className="row fold" aria-expanded={!closed.includes(project.id)} onClick={() => onToggle(project)}>
              {closed.includes(project.id) ? <RightIcon /> : <DownIcon />}
              {project.name}
            </button>
            <More name={project.name} onRename={() => actions.onRenameProject(project)} onDelete={() => actions.onDeleteProject(project)} />
            <button type="button" className="icon" aria-label={`「${project.name}」にフォルダを追加`} onClick={() => onAddFolder(project)}>
              <PlusIcon size={16} />
            </button>
          </div>
          {!closed.includes(project.id) && project.folders?.map((folder) => (
            <div key={folder.id} className="folder">
              <button
                type="button"
                className="row"
                aria-current={folder.id === selected?.id}
                style={{ paddingLeft: 12 + folder.depth * 18 }}
                onClick={() => onSelect(folder)}
              >
                <FolderIcon />
                {folder.name}
              </button>
              <div className="row-tools">
                <More name={folder.name} onRename={() => actions.onRenameFolder(folder)} onDelete={() => actions.onDeleteFolder(project, folder)} />
                <button type="button" className="icon" aria-label={`「${folder.name}」の中にフォルダを追加`} onClick={() => onAddFolder(project, folder)}>
                  <PlusIcon size={16} />
                </button>
              </div>
            </div>
          ))}
        </section>
      ))}
      <button type="button" className="row add-project" onClick={onAddProject}>
        <PlusIcon size={14} />
        プロジェクトを追加
      </button>
      <button type="button" className="row access" aria-current={access} onClick={onAccess}>
        AI接続
      </button>
    </nav>
  );
}

function More({ name, onRename, onDelete }: { name: string; onRename: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState(false);
  return (
    <>
      <button type="button" className="icon more" aria-label={`「${name}」の操作`} aria-expanded={menu} onClick={() => setMenu(true)}>
        <MoreIcon />
      </button>
      {menu && (
        <Menu onClose={() => setMenu(false)}>
          <button type="button" className="row" onClick={onRename}>
            名前を変える
          </button>
          <hr />
          <button type="button" className="row" onClick={onDelete}>
            削除
          </button>
        </Menu>
      )}
    </>
  );
}
