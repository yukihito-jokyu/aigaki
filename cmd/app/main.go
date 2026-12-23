package main

import (
	"log"

	"aigaki/frontend"
	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/wails"
	"aigaki/internal/usecase/session"
)

func main() {
	app := wails.New(frontend.Assets)
	files := session.New(app.NotifyChange, document.Document{ID: "untitled", Name: "無題"})
	if err := app.Run(screen.NewDocuments(files)); err != nil {
		log.Fatal(err)
	}
}
