package service

import (
	"crypto/ed25519"
	"dacapo/backend/utils"
	"errors"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/fynelabs/selfupdate"
)

type appUpdate struct {
	upgrade chan bool
	restart chan bool
}

type AppUpdaterService struct {
	wsService *WebSocketService
	mu        sync.Mutex
	version   string
	pending   *appUpdate
}

func (s *AppUpdaterService) SetVersion(version string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.version = version
}

func (s *AppUpdaterService) CleanBackup() {
	if !windowsAssets {
		return
	}
	const path = ".DaCapo.exe.old"
	if _, err := os.Stat(path); err == nil {
		if err := os.Remove(path); err != nil {
			utils.Logger.Errorf("Failed to delete old executable file: %v", err)
			return
		}
		utils.Logger.Infof("Deleted old executable file: %s", path)
	}
}

func (s *AppUpdaterService) Start(manual bool) error {
	if !windowsAssets {
		return errors.New("Application self-update is only available on Windows")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pending != nil {
		return errors.New("Update already in progress")
	}
	s.pending = &appUpdate{upgrade: make(chan bool, 1), restart: make(chan bool, 1)}
	go s.run(s.version, manual, s.pending)
	return nil
}

func (s *AppUpdaterService) run(version string, manual bool, pending *appUpdate) {
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.pending = nil
	}()

	broadcast := s.wsService.broadcastAppUpdate
	utils.Logger.Info("Starting application update process...")
	if version == "" {
		broadcast("update_error", nil, "Application version not available")
		return
	}

	publicKey := ed25519.PublicKey{188, 205, 250, 191, 69, 34, 46, 0, 221, 241, 91, 230, 234, 166, 224, 161, 228, 14, 150, 61, 79, 28, 75, 97, 181, 215, 227, 244, 26, 110, 138, 109}
	config := &selfupdate.Config{
		Source:    newUpdateSource(version),
		PublicKey: publicKey,
		UpgradeConfirmCallback: func(message string) bool {
			if manual {
				utils.Logger.Info("Auto-confirming upgrade for manual update request")
				return true
			}

			broadcast("update_confirm_upgrade", nil, message)
			select {
			case confirmed := <-pending.upgrade:
				return confirmed
			case <-time.After(180 * time.Second):
				utils.Logger.Warn("Upgrade confirmation timeout, canceling update")
				broadcast("update_error", nil, "Upgrade confirmation timeout")
				return false
			}
		},
		ProgressCallback: func(progress float64, err error) {
			if err != nil {
				broadcast("update_error", nil, fmt.Sprintf("Progress error: %v", err))
				return
			}
			broadcast("update_progress", map[string]any{
				"progress":    progress,
				"description": fmt.Sprintf("Download progress: %.1f%%", progress*100),
			}, "")
		},
		RestartConfirmCallback: func() bool {
			broadcast("update_confirm_restart", nil, "Update complete, restart now?")
			confirmed := <-pending.restart
			if confirmed {
				broadcast("update_restart_started", nil, "Restarting application...")
			}
			return confirmed
		},
	}

	updater, err := selfupdate.Manage(config)
	if err != nil {
		broadcast("update_error", nil, fmt.Sprintf("Failed to create updater: %v", err))
		utils.Logger.Error("Failed to create updater:", err)
		return
	}
	if err := updater.CheckNow(); err != nil {
		broadcast("update_error", nil, fmt.Sprintf("Update process failed: %v", err))
		utils.Logger.Error("Failed to perform update:", err)
		return
	}
	broadcast("update_complete", nil, "Update process completed successfully")
	utils.Logger.Info("Self-update process completed")
}

func (s *AppUpdaterService) ConfirmUpgrade(confirmed bool) {
	s.confirm("upgrade", confirmed)
}

func (s *AppUpdaterService) ConfirmRestart(confirmed bool) {
	s.confirm("restart", confirmed)
}

func (s *AppUpdaterService) confirm(action string, confirmed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var confirmation chan bool
	if s.pending != nil {
		confirmation = s.pending.upgrade
		if action == "restart" {
			confirmation = s.pending.restart
		}
	}
	select {
	case confirmation <- confirmed:
		utils.Logger.Infof("%s confirmation received: %v", action, confirmed)
	default:
		utils.Logger.Warnf("No pending %s confirmation", action)
	}
}
