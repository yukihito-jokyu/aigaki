package main

import (
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"

	"aigaki/frontend"
	"aigaki/internal/document"
	"aigaki/internal/session"
)

const documentChanged = "document:changed"

func init() {
	application.RegisterEvent[session.Change](documentChanged)
}

func main() {
	var app *application.App
	var window *application.WebviewWindow

	files := session.New(func(change session.Change) { app.Event.Emit(documentChanged, change) })
	if _, err := files.Open(untitled(), 0); err != nil {
		log.Fatal(err)
	}

	app = application.New(application.Options{
		Name:     "aigaki",
		Services: []application.Service{application.NewService(&Documents{session: files})},
		Assets:   application.AssetOptions{Handler: application.AssetFileServerFS(frontend.Assets)},
		Mac:      application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "dev.aigaki.app",
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				// Wails はメインスレッドで次の起動の知らせを渡すので、ここでメインスレッドを待つと互いに待ち合って固まる。
				application.InvokeAsync(func() {
					window.UnMinimise()
					window.Focus()
				})
			},
		},
	})

	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "aigaki",
		Width:            1440,
		Height:           900,
		Mac:              application.MacWindow{TitleBar: application.MacTitleBarHidden},
		BackgroundColour: application.NewRGB(0xf8, 0xfc, 0xff),
		URL:              "/",
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

func untitled() document.Contents {
	page := document.NewID[document.PageID]()
	return document.Contents{
		ID:       "untitled",
		Settings: document.Settings{Name: "無題", Mode: document.Light, PageOrder: []document.PageID{page}},
		Pages:    map[document.PageID]document.Page{page: {Name: "ページ 1"}},
	}
}
