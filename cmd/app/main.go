package main

import (
	"log"

	"aigaki/frontend"
	"aigaki/internal/adapter/agent"
	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/agentsocket"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/wails"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func main() {
	app := wails.New(frontend.Assets)
	files := session.New(app.NotifyChange)
	path, err := appfolder.Path()
	if err != nil {
		log.Fatal(err)
	}
	storage, err := appfolder.Open(path)
	if err != nil {
		log.Fatal(err)
	}
	defer storage.Close()
	designs, err := workspace.Open(storage, files)
	if err != nil {
		log.Fatal(err)
	}
	if _, err := files.Open(untitled(), 0); err != nil {
		log.Fatal(err)
	}
	go func() {
		log.Print("AI の依頼を受け付けられません: ", agentsocket.Serve(path, (&agent.App{Workspace: designs}).Do))
	}()
	if err := app.Run(screen.NewDocuments(files)); err != nil {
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
