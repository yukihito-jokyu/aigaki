package workspace

import (
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

var (
	ErrNotFound     = errors.New("対象が見つかりません")
	ErrName         = errors.New("名前が正しくありません")
	ErrOtherProject = errors.New("ほかのプロジェクトには移せません")
	ErrCycle        = errors.New("フォルダを自分の中には移せません")
	ErrNotEmpty     = errors.New("中にファイルかフォルダがあります")
)

type (
	ProjectID string
	FolderID  string
)

type Project struct {
	ID   ProjectID
	Name string
}

type Folder struct {
	ID      FolderID
	Project ProjectID
	Parent  FolderID
	Name    string
}

type State string

const (
	Pending State = "pending"
	Present State = "present"
	Missing State = "missing"
)

type File struct {
	Body
	Folder FolderID
	State  State
}

type Body struct {
	ID       document.FileID
	Name     string
	Revision int
	SavedAt  time.Time
}

type Index struct {
	Projects []Project
	Folders  []Folder
	Files    []File
}

type Images func(document.AssetID) (io.ReadCloser, error)

type FoundBody struct {
	Body
	Unreadable bool
}

type Storage interface {
	Index() (Index, error)
	AddProject(Project) error
	RenameProject(ProjectID, string) error
	RemoveProject(ProjectID) error
	AddFolder(folder Folder, holding ...document.FileID) error
	MoveFolder(id, parent FolderID) error
	RenameFolder(FolderID, string) error
	RemoveFolder(FolderID) error
	Place(document.FileID, FolderID) error
	Record(State, ...Body) error

	Bodies() ([]FoundBody, error)
	HasBody(document.FileID) (bool, error)
	Load(document.FileID) (session.Snapshot, error)
	Image(document.FileID, document.AssetID, document.AssetType) (io.ReadCloser, error)
	Save(session.Snapshot, Images) (Body, error)
	LoadOutside(path string) (session.Snapshot, Images, io.Closer, error)
	LoadImage(path string) (document.Asset, []byte, error)

	Copies() ([]Copy, error)
	SaveCopy(CopyName, session.Snapshot, map[document.AssetID][]byte, time.Time) error
	CopyImage(CopyName, document.AssetID, document.AssetType) (io.ReadCloser, error)
	KeepCopy(CopyName) error
	RemoveCopy(CopyName) error
}

type Workspace struct {
	storage Storage
	session *session.Session
	mu      sync.Mutex
	unsaved []Copy

	copying sync.Mutex
	copies  map[document.FileID]written

	draftMu sync.Mutex
	draft   *draft

	originals originals
}

func Open(storage Storage, session *session.Session) (*Workspace, error) {
	w := &Workspace{storage: storage, session: session, copies: map[document.FileID]written{}}
	if err := w.reconcile(); err != nil {
		return w, err
	}
	w.findUnsaved()
	return w, nil
}

func (w *Workspace) reconcile() error {
	index, err := w.storage.Index()
	if err != nil {
		return err
	}
	bodies, err := w.storage.Bodies()
	if err != nil {
		return err
	}
	missing := map[document.FileID]File{}
	for _, file := range index.Files {
		missing[file.ID] = file
	}
	var present, gone []Body
	for _, body := range bodies {
		file, indexed := missing[body.ID]
		delete(missing, body.ID)
		if body.Unreadable && indexed && file.State != Pending {
			body.Body = file.Body
		}
		if file.State != Present || file.Body != body.Body {
			present = append(present, body.Body)
		}
	}
	for _, file := range missing {
		if file.State == Present {
			gone = append(gone, file.Body)
		}
	}
	if err := errors.Join(w.storage.Record(Present, present...), w.storage.Record(Missing, gone...)); err != nil {
		return err
	}
	return w.placeStrays()
}

func (w *Workspace) placeStrays() error {
	index, err := w.list()
	if err != nil || len(index.Folders) == 0 {
		return err
	}
	for _, file := range index.Files {
		if file.Folder != "" {
			continue
		}
		if err := w.storage.Place(file.ID, index.Folders[0].ID); err != nil {
			return err
		}
	}
	return nil
}

func (w *Workspace) List() (Index, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.list()
}

func (w *Workspace) list() (Index, error) {
	index, err := w.storage.Index()
	index.Files = slices.DeleteFunc(index.Files, func(f File) bool { return f.State != Present })
	index.Folders = index.shownOrder()
	return index, err
}

func (w *Workspace) CreateProject(name string) (ProjectID, error) {
	if err := checkName(name); err != nil {
		return "", err
	}
	project := Project{document.NewID[ProjectID](), name}
	return project.ID, w.storage.AddProject(project)
}

func (w *Workspace) RenameProject(id ProjectID, name string) error {
	if err := checkName(name); err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	if err := index.checkProject(id); err != nil {
		return err
	}
	return w.storage.RenameProject(id, name)
}

func (w *Workspace) DeleteProject(id ProjectID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	if err := index.checkProject(id); err != nil {
		return err
	}
	if slices.ContainsFunc(index.Folders, func(f Folder) bool { return f.Project == id }) {
		return ErrNotEmpty
	}
	return w.storage.RemoveProject(id)
}

func (w *Workspace) CreateFolder(project ProjectID, parent FolderID, name string) (FolderID, error) {
	if err := checkName(name); err != nil {
		return "", err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return "", err
	}
	if err := index.checkProject(project); err != nil {
		return "", err
	}
	if err := index.checkParent(project, parent); err != nil {
		return "", err
	}
	folder := Folder{document.NewID[FolderID](), project, parent, name}
	var strays []document.FileID
	if len(index.Folders) == 0 {
		for _, file := range index.Files {
			strays = append(strays, file.ID)
		}
	}
	return folder.ID, w.storage.AddFolder(folder, strays...)
}

func (w *Workspace) MoveFolder(id, parent FolderID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	folder, err := index.folder(id)
	if err != nil {
		return err
	}
	if err := index.checkParent(folder.Project, parent); err != nil {
		return err
	}
	for ancestor := parent; ancestor != ""; {
		if ancestor == id {
			return ErrCycle
		}
		above, err := index.folder(ancestor)
		if err != nil {
			return err
		}
		ancestor = above.Parent
	}
	return w.storage.MoveFolder(id, parent)
}

func (w *Workspace) RenameFolder(id FolderID, name string) error {
	if err := checkName(name); err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	if _, err := index.folder(id); err != nil {
		return err
	}
	return w.storage.RenameFolder(id, name)
}

func (w *Workspace) DeleteFolder(id FolderID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	if _, err := index.folder(id); err != nil {
		return err
	}
	if slices.ContainsFunc(index.Folders, func(f Folder) bool { return f.Parent == id }) ||
		slices.ContainsFunc(index.Files, func(f File) bool { return f.Folder == id }) {
		return ErrNotEmpty
	}
	return w.storage.RemoveFolder(id)
}

func (w *Workspace) CreateFile(folder FolderID, name string) (document.FileID, error) {
	if err := checkName(name); err != nil {
		return "", err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.checkFolder(folder); err != nil {
		return "", err
	}
	page := document.NewID[document.PageID]()
	contents := document.Contents{
		ID:       document.NewID[document.FileID](),
		Settings: document.Settings{Name: name, Mode: document.Light, PageOrder: []document.PageID{page}},
		Pages:    map[document.PageID]document.Page{page: {Name: "ページ1"}},
	}
	return contents.ID, w.register(contents, folder, nil)
}

func (w *Workspace) MoveFile(id document.FileID, to FolderID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	index, err := w.list()
	if err != nil {
		return err
	}
	file, err := index.file(id)
	if err != nil {
		return err
	}
	target, err := index.folder(to)
	if err != nil {
		return err
	}
	if file.Folder != "" {
		from, err := index.folder(file.Folder)
		if err != nil {
			return err
		}
		if from.Project != target.Project {
			return ErrOtherProject
		}
	}
	return w.storage.Place(id, to)
}

func (w *Workspace) OpenFile(id document.FileID) (session.Snapshot, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if open, err := w.session.Get(id); err == nil {
		return open, nil
	}
	if _, err := w.file(id); err != nil {
		return session.Snapshot{}, err
	}
	version, err := w.storage.Load(id)
	if err != nil {
		return session.Snapshot{}, err
	}
	contents := version.Document.Contents()
	held := maps.Clone(contents.Assets)
	contents.DropUnusedAssets()
	w.keepForCopies(id, contents.Assets, held)
	return w.session.Open(contents, version.Revision)
}

func (w *Workspace) ReadFile(id document.FileID) (session.Snapshot, error) {
	version, _, err := w.latest(id)
	return version, err
}

func (w *Workspace) CloseFile(id document.FileID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	defer w.dropClosedOriginals()
	_, err := w.close(id)
	return err
}

func (w *Workspace) close(id document.FileID) (reopen func(), err error) {
	for {
		failure := w.save(w.session, id, true)
		reopen, err := w.session.Close(id)
		if !errors.Is(err, session.ErrUnsaved) {
			return reopen, err
		}
		if failure != nil {
			return nil, failure
		}
	}
}

func (w *Workspace) DeleteFile(id document.FileID, trash func(document.FileID) error) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	defer w.dropClosedOriginals()
	reopen, err := w.close(id)
	if errors.Is(err, session.ErrNotOpen) {
		return w.moveToTrash(id, trash)
	}
	if err != nil {
		return err
	}
	if err := w.moveToTrash(id, trash); err != nil {
		reopen()
		return err
	}
	return nil
}

func (w *Workspace) moveToTrash(id document.FileID, trash func(document.FileID) error) error {
	file, err := w.file(id)
	if err != nil {
		return err
	}
	found, err := w.storage.HasBody(id)
	if err != nil {
		return err
	}
	if err := w.storage.Record(Missing, file.Body); err != nil || !found {
		return err
	}
	if err := trash(id); err != nil {
		return errors.Join(err, w.storage.Record(Present, file.Body))
	}
	return nil
}

func (w *Workspace) AutoSave(id document.FileID) {
	go func() {
		w.mu.Lock()
		w.save(w.session, id, false)
		w.mu.Unlock()
		w.protect(w.failedAndNotTried)
	}()
}

func (w *Workspace) Save(id document.FileID) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.save(w.session, id, true)
}

func (w *Workspace) AskToQuit() (quit int) {
	return w.session.AskToQuit()
}

func (w *Workspace) SaveAll(quit int) (ok bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	defer w.session.StopQuitting()
	files, _ := w.session.Saves()
	for _, file := range files {
		if !w.session.KeepQuitting(quit) {
			return false
		}
		w.save(w.session, file.Document.ID(), true)
	}
	files, _ = w.session.Saves()
	return w.session.KeepQuitting(quit) && !slices.ContainsFunc(files, func(f session.Save) bool { return f.State == session.Failed })
}

func (w *Workspace) AllSaved() bool {
	if w.heldDraft() != nil {
		return false
	}
	if !w.mu.TryLock() {
		return false
	}
	defer w.mu.Unlock()
	files, _ := w.session.Saves()
	return !slices.ContainsFunc(files, func(f session.Save) bool { return f.Saved != f.Revision })
}

func (w *Workspace) Discard(ids []document.FileID) {
	w.mu.Lock()
	w.session.Discard(ids)
	w.dropClosedOriginals()
	w.mu.Unlock()
	w.protect(anyFile)
}

func (w *Workspace) save(files *session.Session, id document.FileID, asked bool) error {
	version, due, err := w.startSave(files, id, asked)
	if err != nil || !due {
		return err
	}
	saved, err := w.storage.Save(version, w.images(version.Document))
	if err == nil {
		w.originals.saved(id, version.Document)
	}
	files.FinishSave(id, asked, err)
	if err != nil {
		err = fmt.Errorf("%w: %w", session.ErrUnsaved, err)
	} else {
		err = w.storage.Record(Present, saved)
	}
	if err != nil {
		log.Printf("ファイル %s を保存できません: %v", id, err)
	}
	return err
}

func (w *Workspace) SavedAt(id document.FileID) time.Time {
	index, _ := w.storage.Index()
	file, _ := index.file(id)
	return file.SavedAt
}

func (w *Workspace) RenameFile(id document.FileID, name string) error {
	if err := checkName(name); err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, err := w.file(id); err != nil {
		return err
	}
	for {
		current, open, err := w.latest(id)
		if err != nil {
			return err
		}
		files := w.session
		if !open {
			files = session.New(func(session.Change) {})
			if _, err := files.Open(current.Document.Contents(), current.Revision); err != nil {
				return err
			}
		}
		_, err = files.Apply(id, current.Revision, document.RenameFile{Name: name})
		if errors.Is(err, session.ErrRevisionConflict) {
			continue
		}
		if err != nil {
			return err
		}
		return w.save(files, id, true)
	}
}

func (w *Workspace) SaveAs(id document.FileID, name string) (session.Snapshot, error) {
	if err := checkName(name); err != nil {
		return session.Snapshot{}, err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	file, err := w.file(id)
	if err != nil {
		return session.Snapshot{}, err
	}
	current, _, err := w.latest(id)
	if err != nil {
		return session.Snapshot{}, err
	}
	contents := current.Document.Contents()
	contents.ID, contents.Settings.Name = document.NewID[document.FileID](), name
	if err := w.register(contents, file.Folder, w.images(current.Document)); err != nil {
		return session.Snapshot{}, err
	}
	defer w.dropClosedOriginals()
	w.originals.share(id, contents.ID, contents.Assets)
	return w.session.Switch(id, current.Revision, contents)
}

func (w *Workspace) latest(id document.FileID) (version session.Snapshot, open bool, err error) {
	if editing, err := w.session.Get(id); err == nil {
		return editing, true, nil
	}
	version, err = w.storage.Load(id)
	return version, false, err
}

func (w *Workspace) Import(path string, folder FolderID) (document.FileID, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.checkFolder(folder); err != nil {
		return "", err
	}
	version, images, source, err := w.storage.LoadOutside(path)
	if err != nil {
		return "", err
	}
	defer source.Close()
	contents := version.Document.Contents()
	if err := checkName(contents.Settings.Name); err != nil {
		return "", err
	}
	taken, err := w.taken(contents.ID)
	if err != nil {
		return "", err
	}
	if taken {
		index, err := w.list()
		if err != nil {
			return "", err
		}
		contents.Settings.Name = index.copyName(contents.Settings.Name, folder)
	}
	if taken || !document.IsGenerated(contents.ID) {
		contents.ID = document.NewID[document.FileID]()
	}
	return contents.ID, w.register(contents, folder, images)
}

func (w *Workspace) taken(id document.FileID) (bool, error) {
	index, err := w.storage.Index()
	if err != nil {
		return false, err
	}
	if slices.ContainsFunc(index.Files, func(f File) bool { return f.ID == id && f.State != Pending }) {
		return true, nil
	}
	return w.storage.HasBody(id)
}

func (w *Workspace) register(contents document.Contents, folder FolderID, images Images) error {
	doc, err := document.New(contents)
	if err != nil {
		return err
	}
	if err := w.storage.Place(contents.ID, folder); err != nil {
		return err
	}
	saved, err := w.storage.Save(session.Snapshot{Document: doc}, images)
	if err != nil {
		return err
	}
	return w.storage.Record(Present, saved)
}

func (w *Workspace) file(id document.FileID) (File, error) {
	index, err := w.list()
	if err != nil {
		return File{}, err
	}
	return index.file(id)
}

func (w *Workspace) checkFolder(id FolderID) error {
	if id == "" {
		return nil
	}
	index, err := w.list()
	if err != nil {
		return err
	}
	_, err = index.folder(id)
	return err
}

func (i Index) file(id document.FileID) (File, error) {
	at := slices.IndexFunc(i.Files, func(f File) bool { return f.ID == id })
	if at < 0 {
		return File{}, fmt.Errorf("ファイル: %w", ErrNotFound)
	}
	return i.Files[at], nil
}

func (i Index) checkProject(id ProjectID) error {
	if !slices.ContainsFunc(i.Projects, func(p Project) bool { return p.ID == id }) {
		return fmt.Errorf("プロジェクト: %w", ErrNotFound)
	}
	return nil
}

func (i Index) folder(id FolderID) (Folder, error) {
	at := slices.IndexFunc(i.Folders, func(f Folder) bool { return f.ID == id })
	if at < 0 {
		return Folder{}, fmt.Errorf("フォルダ: %w", ErrNotFound)
	}
	return i.Folders[at], nil
}

func (i Index) shownOrder() []Folder {
	var shown []Folder
	var show func(ProjectID, FolderID)
	show = func(project ProjectID, parent FolderID) {
		for _, folder := range i.Folders {
			if folder.Project == project && folder.Parent == parent {
				shown = append(shown, folder)
				show(project, folder.ID)
			}
		}
	}
	for _, project := range i.Projects {
		show(project.ID, "")
	}
	return shown
}

func (i Index) copyName(name string, folder FolderID) string {
	first := name + " コピー"
	copied := first
	for n := 2; slices.ContainsFunc(i.Files, func(f File) bool { return f.Folder == folder && f.Name == copied }); n++ {
		copied = fmt.Sprintf("%s %d", first, n)
	}
	return copied
}

func (i Index) checkParent(project ProjectID, parent FolderID) error {
	if parent == "" {
		return nil
	}
	folder, err := i.folder(parent)
	if err == nil && folder.Project != project {
		err = ErrOtherProject
	}
	return err
}

func checkName(name string) error {
	if strings.TrimSpace(name) == "" || !utf8.ValidString(name) {
		return ErrName
	}
	return nil
}
