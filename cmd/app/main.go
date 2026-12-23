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
)

func main() {
	app := wails.New(frontend.Assets)
	files := session.New(app.NotifyChange)
	if _, err := files.Open(untitled(), 0); err != nil {
		log.Fatal(err)
	}
	folder, err := appfolder.Path()
	if err != nil {
		log.Fatal(err)
	}
	go func() {
		log.Print("AI の依頼を受け付けられません: ", agentsocket.Serve(folder, new(agent.App).Do))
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
