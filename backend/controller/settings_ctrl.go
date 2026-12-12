package controller

import (
	"dacapo/backend/model"
	"dacapo/backend/service"
	"dacapo/backend/utils"
	"net/http"

	"github.com/gin-gonic/gin"
)

// GetSettings retrieves application settings
func GetSettings(c *gin.Context) {
	settings, err := model.LoadSettings()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Failed to load settings",
		})
		utils.Logger.Error("Failed to load settings:", err)
		return
	}

	response := model.RspSettings{
		Language:               settings.Language,
		RunOnStartup:           settings.RunOnStartup,
		SchedulerCron:          settings.SchedulerCron,
		SchedulerShortcut:      settings.SchedulerShortcut,
		StopForegroundShortcut: settings.StopForegroundShortcut,
		ShortcutErrors:         service.GlobalShortcutErrors(),
		AutoActionTrigger:      settings.AutoActionTrigger,
		AutoActionCron:         settings.AutoActionCron,
		AutoActionType:         settings.AutoActionType,
		MaxBgConcurrent:        settings.MaxBgConcurrent,
		ServerChanSendKey:      settings.ServerChanSendKey,
		ListenRemote:           settings.ListenRemote,
		AccessToken:            settings.AccessToken,
		AutoStart:              settings.AutoStart,
		CloseAction:            settings.CloseAction,
	}

	c.JSON(http.StatusOK, response)
}

// UpdateSettings updates application settings
func UpdateSettings(c *gin.Context) {
	var req model.ReqUpdateSettings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format:", err)
		return
	}

	if err := model.UpdateSettings(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Failed to save settings",
		})
		utils.Logger.Error("Failed to save settings:", err)
		return
	}
	if req.SchedulerCron != nil {
		if err := Services.SchedulerService().ReloadSchedulerCrons(); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to reload scheduler cron"})
			utils.Logger.Error("Failed to reload scheduler cron:", err)
			return
		}
	}

	if req.SchedulerShortcut != nil || req.StopForegroundShortcut != nil {
		service.ReloadGlobalShortcuts()
	}

	// Reload notification service if SendKey was updated
	if req.ServerChanSendKey != nil {
		sm := service.GetServiceManager()
		if err := sm.ReloadNotificationService(); err != nil {
			utils.Logger.Warn("Failed to reload notification service:", err)
			// Don't fail the request, just log the warning
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}
