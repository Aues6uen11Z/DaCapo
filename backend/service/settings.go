package service

import (
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"fmt"
)

func GetSettings() (model.RspSettings, error) {
	settings, err := model.LoadSettings()
	if err != nil {
		return model.RspSettings{}, err
	}
	return model.RspSettings{
		Language:               settings.Language,
		RunOnStartup:           settings.RunOnStartup,
		SchedulerCron:          settings.SchedulerCron,
		SchedulerShortcut:      settings.SchedulerShortcut,
		StopForegroundShortcut: settings.StopForegroundShortcut,
		ShortcutErrors:         GlobalShortcutErrors(),
		AutoActionTrigger:      settings.AutoActionTrigger,
		AutoActionCron:         settings.AutoActionCron,
		AutoActionType:         settings.AutoActionType,
		MaxBgConcurrent:        settings.MaxBgConcurrent,
		ServerChanSendKey:      settings.ServerChanSendKey,
		ListenRemote:           settings.ListenRemote,
		AccessToken:            settings.AccessToken,
		AutoStart:              settings.AutoStart,
		CloseAction:            settings.CloseAction,
	}, nil
}

func UpdateSettings(req *model.ReqUpdateSettings) error {
	if err := model.UpdateSettings(req); err != nil {
		return fmt.Errorf("Failed to save settings: %w", err)
	}
	if req.SchedulerCron != nil {
		if err := GetServiceManager().SchedulerService().ReloadSchedulerCrons(); err != nil {
			return fmt.Errorf("Failed to reload scheduler cron: %w", err)
		}
	}
	if req.SchedulerShortcut != nil || req.StopForegroundShortcut != nil {
		ReloadGlobalShortcuts()
	}
	if req.ServerChanSendKey != nil {
		if err := GetServiceManager().ReloadNotificationService(); err != nil {
			utils.Logger.Warn("Failed to reload notification service:", err)
		}
	}
	return nil
}
