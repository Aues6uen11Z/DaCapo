package app

import (
	"context"
	"dacapo/backend/utils"
	"errors"
	"os"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func closeApp(ctx context.Context) {
	utils.Logger.Info("Application shutdown...")
	if ctx == nil {
		utils.Logger.Warn("App context not available, using force close")
		os.Exit(0)
	}

	// Give the application time to complete current operations.
	time.Sleep(3 * time.Second)
	runtime.Quit(ctx)
}

func runPowerAction(action string, run func() error) {
	utils.Logger.Infof("Initiating system %s...", action)
	err := run()
	if errors.Is(err, errors.ErrUnsupported) {
		utils.Logger.Warnf("System %s is not supported on this operating system", action)
	} else if err != nil {
		utils.Logger.Errorf("System %s failed: %v", action, err)
	}
}
