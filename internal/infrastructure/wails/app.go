package wails

import (
	"io/fs"

	"github.com/wailsapp/wails/v3/pkg/application"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/usecase/session"
)

func init() {
	application.RegisterEvent[screen.Change](screen.DocumentChanged)
}

type App struct {
	app    *application.App
	window *application.WebviewWindow
}

func New(assets fs.FS) *App {
	a := &App{}
	a.app = application.New(application.Options{
		Name:   "aigaki",
		Assets: application.AssetOptions{Handler: application.AssetFileServerFS(assets)},
		Mac:    application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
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
	a.window = a.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "aigaki",
		Width:            1440,
		Height:           900,
		Mac:              application.MacWindow{TitleBar: application.MacTitleBarHidden},
		BackgroundColour: application.NewRGB(0xf8, 0xfc, 0xff),
		URL:              "/",
	})
	return a
}

func (a *App) NotifyChange(change session.Change) {
	a.app.Event.Emit(screen.DocumentChanged, screen.Change(change))
}

func (a *App) Run(documents *screen.Documents) error {
	a.app.RegisterService(application.NewService(documents))
	return a.app.Run()
}
