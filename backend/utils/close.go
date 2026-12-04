package utils

import (
	"os"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// CloseApp closes the application.
func CloseApp() {
	Logger.Info("Application shutdown...")

	// Give the application some time to complete current operations.
	time.Sleep(3 * time.Second)

	if app := application.Get(); app != nil {
		app.Quit()
		return
	}
	Logger.Warn("Application instance not available, using force close")
	os.Exit(0)
}
