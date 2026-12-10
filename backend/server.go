package main

import (
	"context"
	"dacapo/backend/controller"
	"dacapo/backend/model"
	"dacapo/backend/router"
	"dacapo/backend/service"
	"dacapo/backend/utils"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	utils.InitLogger()
	defer utils.Logger.Sync()

	model.InitDB()
	defer model.CloseDB()

	// Check if the symlink is valid, if not, create it
	paths, err := model.GetConfigPaths()
	if err == nil {
		for _, path := range paths {
			utils.CheckLink(path[0], path[1])
		}
	}

	// Start file watcher for instance configuration files
	fileWatcher := controller.GetFileWatcher()
	if fileWatcher != nil {
		if err := fileWatcher.Start(); err != nil {
			utils.Logger.Errorf("Failed to start file watcher: %v", err)
		}
		defer fileWatcher.Stop()
	}
	defer service.GetInstanceLogService().CloseAll()

	settings, err := model.LoadSettings()
	if err != nil {
		utils.Logger.Fatal("Failed to load settings")
	}
	if settings.NormalizeListenRange() {
		if err := model.SaveSettings(settings); err != nil {
			utils.Logger.Warn("Failed to save normalized settings:", err)
		} else {
			utils.Logger.Warn("Missing access token for LAN mode, fell back to local mode")
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	server := &http.Server{Addr: settings.ListenAddr(), Handler: router.SetupRouter()}
	serverErr := make(chan error, 1)
	go func() { serverErr <- server.ListenAndServe() }()

	c := service.StartScheduler(settings, stop)
	var serverFailure error
	select {
	case <-ctx.Done():
	case err := <-serverErr:
		if !errors.Is(err, http.ErrServerClosed) {
			serverFailure = err
		}
	}
	cronStopped := c.Stop()
	schedulerService := service.GetServiceManager().SchedulerService()
	schedulerService.UpdateSchedulerState("stop", "")
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		utils.Logger.Errorf("Failed to get instances during shutdown: %v", err)
	} else {
		for _, instance := range instances {
			if tm := model.GetScheduler().GetTaskManager(instance.Name); tm != nil && tm.Status == model.StatusRunning {
				schedulerService.UpdateSchedulerState("stop", instance.Name)
			}
		}
	}
	<-cronStopped.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		utils.Logger.Errorf("HTTP server shutdown failed: %v", err)
	}
	return serverFailure
}
