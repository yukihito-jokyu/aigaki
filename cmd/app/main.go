package main

import (
	"log"
	"time"

	"aigaki/frontend"
	"aigaki/internal/adapter/agent"
	"aigaki/internal/adapter/screen"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/fonts"
	"aigaki/internal/infrastructure/wails"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func main() {
	app := wails.New(frontend.Assets, fonts.Handler())
	var designs *workspace.Workspace
	files := session.New(func(change session.Change) {
		app.NotifyChange(change)
		designs.AutoSave(change.FileID)
	})
	path, err := appfolder.Path()
	if err != nil {
		log.Fatal(err)
	}
	storage, err := appfolder.Open(path)
	if err != nil {
		log.Fatal(err)
	}
	defer storage.Close()
	if designs, err = workspace.Open(storage, files); err != nil {
		log.Fatal(err)
	}
	go designs.KeepCopies(time.Tick(workspace.CopyInterval))
	go func() {
		log.Print("AI の依頼を受け付けられません: ", agentsocket.Serve(path, (&agent.App{Files: designs}).Do))
	}()
	if err := app.Run(screen.NewDocuments(files, designs, app), designs, storage.Path); err != nil {
		log.Fatal(err)
	}
}
