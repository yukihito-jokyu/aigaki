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

	files := session.New(
		func(change session.Change) { app.Event.Emit(documentChanged, change) },
		document.Document{ID: "untitled", Name: "無題"},
	)

	app = application.New(application.Options{
		Name:     "aigaki",
		Services: []application.Service{application.NewService(&Documents{session: files})},
		Assets:   application.AssetOptions{Handler: application.AssetFileServerFS(frontend.Assets)},
		Mac:      application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "dev.aigaki.app",
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				window.UnMinimise()
				window.Focus()
			},
		},
	})

	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "aigaki",
		Width:            1440,
		Height:           900,
		Mac:              application.MacWindow{TitleBar: application.MacTitleBarHiddenInset},
		BackgroundColour: application.NewRGB(0xf8, 0xfc, 0xff),
		URL:              "/",
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
