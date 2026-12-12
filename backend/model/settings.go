package model

import (
	"dacapo/backend/utils"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/robfig/cron/v3"
	"gopkg.in/yaml.v3"
)

// Values of AppSettings.CloseAction, the behaviour of the window close button on Windows.
const (
	// CloseActionAsk prompts on every close until the user picks an action, which is then saved.
	CloseActionAsk = "ask"
	// CloseActionBackground hides the window to the tray and keeps running.
	CloseActionBackground = "background"
	// CloseActionQuit shuts the application down.
	CloseActionQuit = "quit"
)

type AppSettings struct {
	PriorityMigrated       bool   `yaml:"priority_migrated"`
	Language               string `yaml:"language"`
	RunOnStartup           bool   `yaml:"run_on_startup"`
	SchedulerCron          string `yaml:"scheduler_cron"`
	SchedulerShortcut      string `yaml:"scheduler_shortcut"`
	StopForegroundShortcut string `yaml:"stop_foreground_shortcut"`
	AutoActionTrigger      string `yaml:"auto_action_trigger"`
	AutoActionCron         string `yaml:"auto_action_cron"`
	AutoActionType         string `yaml:"auto_action_type"`
	MaxBgConcurrent        int    `yaml:"max_bg_concurrent"`
	ServerChanSendKey      string `yaml:"serverchan_sendkey"`
	ListenRemote           bool   `yaml:"listen_remote"`
	AccessToken            string `yaml:"access_token"`
	AutoStart              bool   `yaml:"auto_start"`
	CloseAction            string `yaml:"close_action"`
}

// ValidCloseAction reports whether action is a known close preference.
func ValidCloseAction(action string) bool {
	switch action {
	case CloseActionAsk, CloseActionBackground, CloseActionQuit:
		return true
	}
	return false
}

var settingsFilePath = "settings.yml"

// LoadSettings loads settings from YAML file
func LoadSettings() (*AppSettings, error) {
	return loadSettingsFromFile(settingsFilePath)
}

// loadSettingsFromFile loads settings from a specific YAML file path.
// It is separated from LoadSettings so tests can drive a temp file.
func loadSettingsFromFile(path string) (*AppSettings, error) {
	settings := &AppSettings{
		// Set default values
		Language:               "", // Empty initially for auto-detection
		RunOnStartup:           false,
		SchedulerCron:          "",
		SchedulerShortcut:      "F8",
		StopForegroundShortcut: "F9",
		AutoActionTrigger:      "scheduler_end",
		AutoActionCron:         "",
		AutoActionType:         "none",
		MaxBgConcurrent:        0,  // Default to 0 (no limit)
		ServerChanSendKey:      "", // Default to empty (disabled)
		ListenRemote:           false,
		AccessToken:            "",
		AutoStart:              false,
		CloseAction:            CloseActionAsk,
	} // Create settings directory if it doesn't exist
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return settings, err
	}

	// Check if settings file exists
	if _, err := os.Stat(path); os.IsNotExist(err) {
		// Create settings file with default values
		if err := SaveSettings(settings); err != nil {
			utils.Logger.Warn("Failed to create default settings file:", err)
		}
		return settings, nil
	}

	// Read existing settings file
	data, err := os.ReadFile(path)
	if err != nil {
		utils.Logger.Warn("Failed to read settings file:", err)
		return settings, err
	}

	// Parse YAML
	if err := yaml.Unmarshal(data, settings); err != nil {
		utils.Logger.Warn("Failed to parse settings file:", err)
		return settings, err
	}

	// An unknown value must not silently pick a behaviour, so fall back to asking.
	if !ValidCloseAction(settings.CloseAction) {
		settings.CloseAction = CloseActionAsk
	}

	// Old settings files may lack newly added keys. Fill them with defaults
	// so upgrades keep a complete settings file instead of staying sparse.
	if err := fillMissingSettings(path, data, settings); err != nil {
		utils.Logger.Warn("Failed to fill missing settings fields:", err)
	}

	return settings, nil
}

// fillMissingSettings writes default values back for keys absent in the file.
func fillMissingSettings(path string, data []byte, settings *AppSettings) error {
	var raw map[string]any
	if err := yaml.Unmarshal(data, &raw); err != nil {
		return err
	}
	changed := false
	if _, ok := raw["scheduler_shortcut"]; !ok {
		changed = true
	}
	if _, ok := raw["stop_foreground_shortcut"]; !ok {
		changed = true
	}
	if _, ok := raw["listen_remote"]; !ok {
		settings.ListenRemote = false
		changed = true
	}
	if _, ok := raw["access_token"]; !ok {
		settings.AccessToken = ""
		changed = true
	}
	if _, ok := raw["auto_start"]; !ok {
		settings.AutoStart = false
		changed = true
	}
	if _, ok := raw["close_action"]; !ok {
		settings.CloseAction = CloseActionAsk
		changed = true
	}
	if changed {
		return saveSettingsToFile(path, settings)
	}
	return nil
}

// ListenAddr returns the listen address derived from ListenRemote.
func (s *AppSettings) ListenAddr() string {
	if s.ListenRemote {
		return "0.0.0.0:48596"
	}
	return "127.0.0.1:48596"
}

// NormalizeListenRange falls back to local mode when LAN mode is enabled
// without an access token, so a broken settings file cannot lock the app out.
// It reports whether recovery changed the value.
func (s *AppSettings) NormalizeListenRange() bool {
	if s.ListenRemote && strings.TrimSpace(s.AccessToken) == "" {
		s.ListenRemote = false
		return true
	}
	return false
}

// SaveSettings saves settings to YAML file
func SaveSettings(settings *AppSettings) error {
	return saveSettingsToFile(settingsFilePath, settings)
}

// saveSettingsToFile marshals and writes settings to a specific path.
// It is separated so fillMissingSettings can target the file being upgraded.
func saveSettingsToFile(path string, settings *AppSettings) error {
	// Create settings directory if it doesn't exist
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}

	// Marshal to YAML
	data, err := yaml.Marshal(settings)
	if err != nil {
		return err
	}

	// Write to file
	return os.WriteFile(path, data, 0600)
}

// UpdateSettings updates specific fields in the settings
func UpdateSettings(updates *ReqUpdateSettings) error {
	settings, err := LoadSettings()
	if err != nil {
		return err
	}

	// Update only provided fields
	if updates.Language != "" {
		settings.Language = updates.Language
	}
	if updates.RunOnStartup != nil {
		settings.RunOnStartup = *updates.RunOnStartup
	}
	if updates.SchedulerCron != nil {
		if *updates.SchedulerCron != "" {
			if _, err := cron.ParseStandard(*updates.SchedulerCron); err != nil {
				return err
			}
		}
		settings.SchedulerCron = *updates.SchedulerCron
	}
	if updates.SchedulerShortcut != nil {
		settings.SchedulerShortcut = *updates.SchedulerShortcut
	}
	if updates.StopForegroundShortcut != nil {
		settings.StopForegroundShortcut = *updates.StopForegroundShortcut
	}
	if updates.AutoActionTrigger != nil {
		settings.AutoActionTrigger = *updates.AutoActionTrigger
	}
	if updates.AutoActionCron != nil {
		settings.AutoActionCron = *updates.AutoActionCron
	}
	if updates.AutoActionType != nil {
		settings.AutoActionType = *updates.AutoActionType
	}
	if updates.MaxBgConcurrent != nil {
		if *updates.MaxBgConcurrent >= 0 {
			settings.MaxBgConcurrent = *updates.MaxBgConcurrent
		}
	}
	if updates.ServerChanSendKey != nil {
		settings.ServerChanSendKey = *updates.ServerChanSendKey
	}
	if updates.ListenRemote != nil {
		settings.ListenRemote = *updates.ListenRemote
	}
	if updates.AccessToken != nil {
		settings.AccessToken = *updates.AccessToken
	}
	if updates.AutoStart != nil {
		settings.AutoStart = *updates.AutoStart
	}
	if updates.CloseAction != nil {
		if !ValidCloseAction(*updates.CloseAction) {
			return errors.New("关闭窗口的方式无效")
		}
		settings.CloseAction = *updates.CloseAction
	}

	// Guard against enabling LAN mode without a token via the UI.
	if settings.ListenRemote && strings.TrimSpace(settings.AccessToken) == "" {
		return errors.New("开启局域网访问时必须设置访问令牌")
	}

	if updates.AutoStart != nil {
		// Apply the registry change immediately; startup re-runs this to
		// self-heal a stale or missing entry.
		if err := utils.SetAutoStart(settings.AutoStart); err != nil {
			utils.Logger.Warn("Failed to update auto start entry:", err)
		}
	}
	return SaveSettings(settings)
}
