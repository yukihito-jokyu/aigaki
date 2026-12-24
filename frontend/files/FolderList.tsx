import { FolderIcon, PlusIcon } from "./icons.tsx";
import type { Folder, Project } from "./library.ts";

type FolderListProps = {
  projects: Project[];
  selected?: Folder;
  onSelect: (folder: Folder) => void;
  onAddProject: () => void;
  onAddFolder: (project: Project, parent?: Folder) => void;
  access: boolean;
  onAccess: () => void;
};

export function FolderList({ projects, selected, onSelect, onAddProject, onAddFolder, access, onAccess }: FolderListProps) {
  return (
    <nav className="sidebar" aria-label="プロジェクト">
      {projects.map((project) => (
        <section key={project.id}>
          <div className="project">
            {project.name}
            <button type="button" className="icon" aria-label={`「${project.name}」にフォルダを追加`} onClick={() => onAddFolder(project)}>
              <PlusIcon size={16} />
            </button>
          </div>
          {project.folders?.map((folder) => (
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
              <button type="button" className="icon" aria-label={`「${folder.name}」の中にフォルダを追加`} onClick={() => onAddFolder(project, folder)}>
                <PlusIcon size={16} />
              </button>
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
