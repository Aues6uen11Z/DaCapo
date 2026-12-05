package main

import (
	"dacapo/backend/app"
	"dacapo/backend/model"
	"dacapo/backend/router"
	"dacapo/backend/service"
	"dacapo/backend/utils"
	"dacapo/build"
	"embed"
	"log"
	"runtime"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/icons"
)

//go:embed all:frontend/dist
var assets embed.FS

var quitting atomic.Bool

func main() {
	utils.InitLogger()
	defer utils.Logger.Sync()

	model.InitDB()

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

	r := router.SetupRouter()
	go r.Run(settings.ListenAddr())

	appInstance := app.NewApp()
	wailsApp := application.New(application.Options{
		Name:        "DaCapo",
		Description: "A graphical script manager driven by configuration files",
		Icon:        build.AppIcon,
		Services: []application.Service{
			application.NewService(appInstance),
		},
		Assets: application.AssetOptions{
			Handler: application.BundledAssetFileServer(assets),
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID:               "com.aues6uen11z.dacapo",
			OnSecondInstanceLaunch: appInstance.OnSecondInstanceLaunch,
		},
		Windows: application.WindowsOptions{
			DisableQuitOnLastWindowClosed: true,
		},
		Linux: application.LinuxOptions{
			DisableQuitOnLastWindowClosed: true,
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
	})

	// The window draws its own title bar. macOS keeps the native frame with a
	// transparent title bar so the system traffic lights stay on the left; other
	// platforms go fully frameless and the UI renders caption buttons on the right.
	mainWindow := wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "main",
		Title:            "DaCapo",
		Width:            1200,
		Height:           800,
		MinWidth:         750,
		MinHeight:        500,
		Frameless:        runtime.GOOS != "darwin",
		BackgroundColour: application.NewRGB(249, 248, 250),
		URL:              "/",
		Windows: application.WindowsWindow{
			NonClientRegionSupport: true,
		},
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBarHiddenInset,
			Backdrop: application.MacBackdropNormal,
		},
	})

	// quitting is set once a shutdown has started. Wails then closes the
	// windows itself, and the hook must not start another shutdown or prompt.
	mainWindow.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		// Windows asks once whether closing hides to the tray or quits; other
		// platforms keep hiding to the tray without asking.
		if runtime.GOOS == "windows" && !quitting.Load() {
			switch app.CloseRequest() {
			case model.CloseActionQuit:
				quitting.Store(true)
				go wailsApp.Quit()
			case model.CloseActionBackground:
				mainWindow.Hide()
			}
			return
		}
		mainWindow.Hide()
	})
	mainWindow.RegisterHook(events.Common.WindowRuntimeReady, func(_ *application.WindowEvent) {
		go appInstance.DomReady()
	})

	systemTray := wailsApp.SystemTray.New()
	systemTray.SetTooltip("DaCapo")
	if runtime.GOOS == "darwin" {
		systemTray.SetTemplateIcon(icons.SystrayMacTemplate)
	} else {
		systemTray.SetIcon(build.AppIcon)
	}

	systemTray.AttachWindow(mainWindow).WindowOffset(2).SetMenu(buildTrayMenu(wailsApp, settings.Language))

	if err := wailsApp.Run(); err != nil {
		log.Fatal(err)
	}
}

func buildTrayMenu(wailsApp *application.App, language string) *application.Menu {
	labels := map[string]string{
		"start": "Start Scheduler",
		"stop":  "Stop Scheduler",
		"quit":  "Quit",
	}
	if language == "zh-CN" {
		labels = map[string]string{
			"start": "启动调度器",
			"stop":  "停止调度器",
			"quit":  "退出",
		}
	}

	menu := wailsApp.NewMenu()
	startItem := menu.Add(labels["start"])
	stopItem := menu.Add(labels["stop"])
	quitItem := menu.Add(labels["quit"])

	schedulerService := service.GetServiceManager().SchedulerService()
	setRunning := func(running bool) {
		startItem.SetEnabled(!running)
		stopItem.SetEnabled(running)
	}
	setRunning(false)
	schedulerService.SetRunningChangeHandler(setRunning)

	startItem.OnClick(func(_ *application.Context) {
		setRunning(true)
		go schedulerService.StartAll()
	})
	stopItem.OnClick(func(_ *application.Context) {
		setRunning(false)
		go schedulerService.StopAll()
	})
	quitItem.OnClick(func(_ *application.Context) {
		quitting.Store(true)
		wailsApp.Quit()
	})
	return menu
}
