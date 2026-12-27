package wails

import (
	"crypto/rand"
	"io/fs"
	"net/http"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func init() {
	application.RegisterEvent[screen.Change](screen.DocumentChanged)
	application.RegisterEvent[string](screen.CommandChosen)
	application.RegisterEvent[int](screen.AccessChanged)
	application.RegisterEvent[screen.Drop](screen.FilesDropped)
}

type App struct {
	app       *application.App
	window    *application.WebviewWindow
	workspace *workspace.Workspace
	path      func(document.FileID) string
	received  sync.Map
}

func New(assets fs.FS, fonts http.Handler) *App {
	a := &App{}
	files := http.NewServeMux()
	files.Handle("/", application.AssetFileServerFS(assets))
	files.Handle("/system-fonts", fonts)
	files.Handle("/system-fonts/", fonts)
	a.app = application.New(application.Options{
		Name:       "aigaki",
		Assets:     application.AssetOptions{Handler: files},
		ShouldQuit: a.shouldQuit,
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "dev.aigaki.app",
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				// Wails はメインスレッドで次の起動の知らせを渡すので、ここでメインスレッドを待つと互いに待ち合って固まる。
				application.InvokeAsync(func() {
					a.window.UnMinimise()
					a.window.Focus()
				})
			},
		},
	})
	a.app.Menu.Set(a.menu())
	a.window = a.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "aigaki",
		Width:            1440,
		Height:           900,
		Mac:              application.MacWindow{TitleBar: application.MacTitleBarHidden},
		BackgroundColour: application.NewRGB(0xf8, 0xfc, 0xff),
		EnableFileDrop:   true,
		URL:              "/",
	})
	a.window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		e.Cancel()
		go a.app.Quit()
	})
	a.window.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		at := e.Context().DropTargetDetails()
		a.app.Event.Emit(screen.FilesDropped, screen.Drop{Received: a.receive(e.Context().DroppedFiles()...), X: at.X, Y: at.Y})
	})
	return a
}

func (a *App) receive(paths ...string) string {
	received := rand.Text()
	a.received.Store(received, paths)
	return received
}

func (a *App) menu() *application.Menu {
	menu := application.DefaultApplicationMenu()
	choose := func(command string) func(*application.Context) {
		return func(*application.Context) { a.app.Event.Emit(screen.CommandChosen, command) }
	}
	file := menu.FindByRole(application.FileMenu).GetSubmenu()
	file.Add("保存").SetAccelerator("CmdOrCtrl+s").OnClick(choose("save"))
	file.Add("別名で保存…").SetAccelerator("CmdOrCtrl+Shift+s").OnClick(choose("saveAs"))
	menu.FindByRole(application.Undo).SetRole(application.NoRole).SetLabel("取り消す").OnClick(choose("undo"))
	menu.FindByRole(application.Redo).SetRole(application.NoRole).SetLabel("やり直す").OnClick(choose("redo"))
	edit := menu.FindByRole(application.EditMenu).GetSubmenu()
	edit.Add("複製").SetAccelerator("CmdOrCtrl+d").OnClick(choose("duplicate"))
	edit.Add("グループにする").SetAccelerator("CmdOrCtrl+g").OnClick(choose("group"))
	edit.Add("グループを解除").SetAccelerator("CmdOrCtrl+Shift+g").OnClick(choose("ungroup"))
	menu.FindByRole(application.ZoomIn).SetRole(application.NoRole).SetLabel("拡大").OnClick(choose("zoomIn"))
	menu.FindByRole(application.ResetZoom).SetRole(application.NoRole).SetLabel("等倍").OnClick(choose("actualSize"))
	menu.FindByRole(application.ZoomOut).SetRole(application.NoRole).SetLabel("縮小").OnClick(choose("zoomOut"))
	return menu
}

func (a *App) shouldQuit() bool {
	if a.workspace.AllSaved() {
		return true
	}
	quit := a.workspace.AskToQuit()
	go func() {
		confirm := func() { a.app.Event.Emit(screen.CommandChosen, "confirm") }
		if a.workspace.ConfirmDraft(confirm) && a.workspace.SaveAll(quit) {
			a.app.Quit()
		}
	}()
	return false
}

func (a *App) NotifyChange(change session.Change) {
	a.app.Event.Emit(screen.DocumentChanged, screen.Change(change))
}

func (a *App) NotifyAccess(sequence int) {
	a.app.Event.Emit(screen.AccessChanged, sequence)
}

func (a *App) ChooseFile() (string, error) {
	return a.app.Dialog.OpenFile().AddFilter("デザインファイル", "*.aigaki").AttachToWindow(a.window).PromptForSingleSelection()
}

func (a *App) ChooseImage() (string, error) {
	path, err := a.app.Dialog.OpenFile().AddFilter("画像", "*.png;*.jpg;*.jpeg").AttachToWindow(a.window).PromptForSingleSelection()
	if path == "" || err != nil {
		return "", err
	}
	return a.receive(path), nil
}

func (a *App) Received(received string) []string {
	paths, _ := a.received.LoadAndDelete(received)
	found, _ := paths.([]string)
	return found
}

func (a *App) Reveal(id document.FileID) error {
	return a.app.Env.OpenFileManager(a.path(id), true)
}

func (a *App) Trash(id document.FileID) error {
	return designfile.Trash(a.path(id))
}

func (a *App) Run(documents *screen.Documents, access *screen.Access, workspace *workspace.Workspace, path func(document.FileID) string) error {
	a.workspace, a.path = workspace, path
	a.app.RegisterService(application.NewServiceWithOptions(documents, application.ServiceOptions{MarshalError: screen.MarshalError, Route: screen.ImageRoute}))
	a.app.RegisterService(application.NewService(access))
	return a.app.Run()
}
