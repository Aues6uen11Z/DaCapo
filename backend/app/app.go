package app

import (
	"context"
	"dacapo/backend/controller"
	"dacapo/backend/model"
	"dacapo/backend/platform"
	"dacapo/backend/service"
	"dacapo/backend/utils"
	"os"
	"path/filepath"
	"time"

	"github.com/robfig/cron/v3"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// Version is replaced by the release build; local builds stay on the dev version.
var Version = "0.0.0-dev"

// App is the Wails service exposed to the frontend.
type App struct{}

// NewApp creates a new App application struct
func NewApp() *App {
	return &App{}
}

func (a *App) ServiceName() string {
	return "App"
}

// ServiceStartup is called before the application starts running.
func (a *App) ServiceStartup(_ context.Context, _ application.ServiceOptions) error {
	utils.Logger.Info("Application is starting up")
	utils.SetAppVersion(Version)

	// Wake up the screen on startup
	if err := platform.WakeScreen(); err != nil {
		utils.Logger.Error("Failed to wake screen: %v", err)
	}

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
	}

	// Check if the old executable file exists and delete it
	oldFilePath := ".DaCapo.exe.old"
	if _, err := os.Stat(oldFilePath); err == nil {
		if err := os.Remove(oldFilePath); err != nil {
			utils.Logger.Errorf("Failed to delete old executable file: %v", err)
		} else {
			utils.Logger.Infof("Deleted old executable file: %s", oldFilePath)
		}
	}
	return nil
}

// ServiceShutdown stops background work before the process exits.
func (a *App) ServiceShutdown() error {
	service.GetServiceManager().SchedulerService().StopAll()

	fileWatcher := controller.GetFileWatcher()
	if fileWatcher != nil && fileWatcher.IsRunning() {
		fileWatcher.Stop()
	}

	service.GetInstanceLogService().CloseAll()
	model.CloseDB()
	return nil
}

// GetVersion returns the application version number
func (a *App) GetVersion() string {
	return Version
}

// GetAccessToken returns the configured access token so the frontend can
// attach it to API and WebSocket requests.
func (a *App) GetAccessToken() string {
	settings, err := model.LoadSettings()
	if err != nil {
		return ""
	}
	utils.Logger.Infof("GetAccessToken loaded (listenRemote=%v)", settings.ListenRemote)
	return settings.AccessToken
}

// OnSecondInstanceLaunch handles when a second instance of the app is launched.
func (a *App) OnSecondInstanceLaunch(secondInstanceData application.SecondInstanceData) {
	utils.Logger.Infoln("User opened second instance from", secondInstanceData.WorkingDir)

	if window, ok := application.Get().Window.GetByName("main"); ok {
		window.Restore()
		window.Show().Focus()
	}
	application.Get().Event.Emit("launchArgs", secondInstanceData.Args)
}

// DomReady is called after the frontend runtime has loaded.
func (a *App) DomReady() {
	settings, err := model.LoadSettings()
	if err != nil {
		utils.Logger.Error("Failed to load settings:", err)
	}

	// Re-register auto start so the Run entry always points at the current
	// executable (self-heals after renames or reinstalls).
	if settings.AutoStart {
		if err := utils.SetAutoStart(true); err != nil {
			utils.Logger.Warn("Failed to refresh auto start entry:", err)
		}
	}

	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		utils.Logger.Error("Failed to get all instances:", err)
		return
	}

	c := cron.New()
	for _, instance := range instances {
		if instance.Ready && instance.CronExpr != "" {
			entryID, err := c.AddFunc(instance.CronExpr, func() {
				service.GetServiceManager().SchedulerService().StartOne(instance.Name)
			})
			if err != nil {
				utils.Logger.Errorf("[%s]: Failed to add cron job: %v", instance.Name, err)
			} else {
				entry := c.Entry(entryID)
				nextRun := entry.Schedule.Next(time.Now()).Format("2006-01-02 15:04:05")
				utils.Logger.Infof("[%s]: Cron job added: %s, next run at %s", instance.Name, instance.CronExpr, nextRun)
			}
		}
	}

	time.Sleep(3 * time.Second)
	scheduler := model.GetScheduler()
	if settings.RunOnStartup {
		utils.Logger.Info("Run on startup is enabled, starting scheduler")
		scheduler.AutoClose = true
		go service.GetServiceManager().SchedulerService().StartAll()
	} else if settings.SchedulerCron != "" {
		scheduler.CronExpr = settings.SchedulerCron
		entryID, err := c.AddFunc(scheduler.CronExpr, func() {
			scheduler.AutoClose = true
			service.GetServiceManager().SchedulerService().StartAll()
		})
		if err != nil {
			utils.Logger.Errorf("Scheduler failed to add cron job: %v", err)
		} else {
			entry := c.Entry(entryID)
			nextRun := entry.Schedule.Next(time.Now()).Format("2006-01-02 15:04:05")
			utils.Logger.Infof("Scheduler cron job added: %s, next run at %s", scheduler.CronExpr, nextRun)
		}
	}

	var closeFunc func()
	switch settings.AutoActionType {
	case "close_app":
		closeFunc = utils.CloseApp
	case "hibernate":
		closeFunc = func() { runPowerAction("hibernation", platform.Hibernate) }
	case "shutdown":
		closeFunc = func() { runPowerAction("shutdown", platform.Shutdown) }
	}

	if settings.AutoActionTrigger == "scheduled" && settings.AutoActionCron != "" && closeFunc != nil {
		entryID, err := c.AddFunc(settings.AutoActionCron, func() {
			if scheduler.AutoClose {
				closeFunc()
			}
		})
		if err != nil {
			utils.Logger.Errorf("Failed to add auto close cron job: %v", err)
		} else {
			entry := c.Entry(entryID)
			nextRun := entry.Schedule.Next(time.Now()).Format("2006-01-02 15:04:05")
			utils.Logger.Infof("Auto close cron job added: %s, next run at %s", settings.AutoActionCron, nextRun)
		}
	} else if settings.AutoActionTrigger == "scheduler_end" {
		scheduler.CloseFunc = closeFunc
	}

	c.Start()
}

// SelectDir opens a directory selection dialog and returns the selected path.
func (a *App) SelectDir() string {
	path, err := application.Get().Dialog.OpenFile().
		CanChooseDirectories(true).
		CanChooseFiles(false).
		SetTitle("Select Directory").
		PromptForSingleSelection()
	if err != nil {
		utils.Logger.Error(err.Error())
	}
	return path
}

// SelectFile opens a file selection dialog and returns the selected path.
func (a *App) SelectFile() string {
	path, err := application.Get().Dialog.OpenFile().
		CanChooseDirectories(false).
		CanChooseFiles(true).
		SetTitle("Select File").
		PromptForSingleSelection()
	if err != nil {
		utils.Logger.Error(err.Error())
	}
	return path
}

// OpenFileExplorer opens the file explorer at the specified directory.
func (a *App) OpenFileExplorer(workDir, logPath, instanceName string) {
	var absPath string
	if logPath == "" {
		absPath = filepath.Join("logs", instanceName)
	} else if filepath.IsAbs(logPath) {
		absPath = logPath
	} else {
		absPath = filepath.Join(workDir, logPath)
	}

	if err := application.Get().Env.OpenFileManager(absPath, false); err != nil {
		utils.Logger.Errorf("Failed to open explorer: %v", err)
	}
}
