package utils

import (
	"os"
	"os/exec"
	"runtime"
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

// Hibernate puts Windows system into hibernation mode
func Hibernate() {
	if runtime.GOOS != "windows" {
		Logger.Warn("Hibernate is only supported on Windows")
	}

	Logger.Info("Initiating system hibernation...")

	cmd := exec.Command("shutdown", "/h", "/f")
	if err := cmd.Run(); err != nil {
		Logger.Errorf("Failed to hibernate system: %v", err)
	}
}

// Shutdown shuts down the system
func Shutdown() {
	Logger.Info("Initiating system shutdown...")

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("shutdown", "/s", "/t", "10", "/f")
	case "linux":
		cmd = exec.Command("sudo", "shutdown", "-h", "+1")
	case "darwin":
		cmd = exec.Command("sudo", "shutdown", "-h", "+1")
	default:
		Logger.Warn("Shutdown is not supported on this operating system")
		return
	}

	if err := cmd.Run(); err != nil {
		Logger.Errorf("Failed to shutdown system: %v", err)
	}
}
