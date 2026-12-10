package service

import (
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
)

var shortcuts struct {
	sync.Mutex
	recording bool
	bindings  [2]string
	errors    map[string]string
}

// ReloadGlobalShortcuts applies saved bindings only in the desktop application.
func ReloadGlobalShortcuts() {
	shortcuts.Lock()
	defer shortcuts.Unlock()
	shortcuts.errors = map[string]string{}
	app := application.Get()
	if app == nil {
		return
	}
	settings, err := model.LoadSettings()
	if err != nil {
		utils.Logger.Error("Failed to load global shortcuts:", err)
		shortcuts.errors["schedulerShortcut"] = err.Error()
		shortcuts.errors["stopForegroundShortcut"] = err.Error()
		return
	}
	desired := [2]string{settings.SchedulerShortcut, settings.StopForegroundShortcut}
	fields := [2]string{"schedulerShortcut", "stopForegroundShortcut"}
	scheduler := GetServiceManager().SchedulerService()
	callbacks := [2]func(){scheduler.Toggle, func() {
		if err := scheduler.StopForeground(); err != nil {
			utils.Logger.Error("Failed to stop foreground task:", err)
		}
	}}
	for i, key := range desired {
		// Existing window shortcuts used Meta; Wails calls this modifier Super.
		desired[i] = strings.ReplaceAll(key, "Meta+", "Super+")
		if shortcuts.recording {
			desired[i] = ""
		}
		if old := shortcuts.bindings[i]; old != "" && old != desired[i] {
			if err := app.GlobalShortcut.Unregister(old); err != nil {
				shortcuts.errors[fields[i]] = err.Error()
			} else {
				shortcuts.bindings[i] = ""
			}
		}
	}
	for i, key := range desired {
		if key == "" || shortcuts.bindings[i] == key || shortcuts.errors[fields[i]] != "" {
			continue
		}
		if err := app.GlobalShortcut.Register(key, callbacks[i]); err != nil {
			shortcuts.errors[fields[i]] = err.Error()
			utils.Logger.Warn("Failed to register global shortcut:", err)
		} else {
			shortcuts.bindings[i] = key
		}
	}
}

func GlobalShortcutErrors() map[string]string {
	shortcuts.Lock()
	defer shortcuts.Unlock()
	errors := map[string]string{}
	for field, message := range shortcuts.errors {
		errors[field] = message
	}
	return errors
}

// SetShortcutRecording releases OS bindings so the recorder receives their keys.
func SetShortcutRecording(recording bool) {
	shortcuts.Lock()
	shortcuts.recording = recording
	shortcuts.Unlock()
	ReloadGlobalShortcuts()
}
