package main

import (
	"log"

	"aigaki/frontend"
	"aigaki/internal/adapter/agent"
	"aigaki/internal/adapter/screen"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/wails"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func main() {
	app := wails.New(frontend.Assets)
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
	if err := openFiles(designs); err != nil {
		log.Fatal(err)
	}
	go func() {
		log.Print("AI の依頼を受け付けられません: ", agentsocket.Serve(path, (&agent.App{Files: designs}).Do))
	}()
	if err := app.Run(screen.NewDocuments(files, designs), designs); err != nil {
		log.Fatal(err)
	}
}

func openFiles(designs *workspace.Workspace) error {
	index, err := designs.List()
	if err != nil {
		return err
	}
	if len(index.Files) == 0 {
		id, err := designs.CreateFile("", "無題")
		if err != nil {
			return err
		}
		_, err = designs.OpenFile(id)
		return err
	}
	for _, file := range index.Files {
		if _, err := designs.OpenFile(file.ID); err != nil {
			log.Printf("ファイル %s を開けません: %v", file.ID, err)
		}
	}
	return nil
}
