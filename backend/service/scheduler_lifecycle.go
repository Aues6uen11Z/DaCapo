package service

import (
	"dacapo/backend/model"
	"dacapo/backend/platform"
	"dacapo/backend/utils"
	"errors"
	"time"

	"github.com/robfig/cron/v3"
)

// StartScheduler shares scheduled jobs and startup actions between both entry points.
func StartScheduler(settings *model.AppSettings, closeApp func()) *cron.Cron {
	c := cron.New()
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		utils.Logger.Error("Failed to get all instances:", err)
		return c
	}

	schedulerService := GetServiceManager().SchedulerService()
	schedulerService.AddSchedulerCrons(c, instances, settings.SchedulerCron)
	scheduler := model.GetScheduler()

	var closeFunc func()
	switch settings.AutoActionType {
	case "close_app":
		closeFunc = closeApp
	case "hibernate":
		closeFunc = func() { runPowerAction("hibernation", platform.Hibernate) }
	case "shutdown":
		closeFunc = func() { runPowerAction("shutdown", platform.Shutdown) }
	}

	if settings.AutoActionTrigger == "scheduled" && settings.AutoActionCron != "" && closeFunc != nil {
		entryID, err := c.AddFunc(settings.AutoActionCron, func() {
			if scheduler.CanAutoClose() {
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
	if settings.RunOnStartup {
		utils.Logger.Info("Run on startup is enabled, starting scheduler")
		scheduler.SetAutoClose(true)
		go schedulerService.StartAll()
	}
	return c
}

// runPowerAction logs unsupported platform actions without changing their behavior.
func runPowerAction(action string, run func() error) {
	utils.Logger.Infof("Initiating system %s...", action)
	err := run()
	if errors.Is(err, errors.ErrUnsupported) {
		utils.Logger.Warnf("System %s is not supported on this operating system", action)
	} else if err != nil {
		utils.Logger.Errorf("System %s failed: %v", action, err)
	}
}
