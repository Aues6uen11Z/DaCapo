package model

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestListenRemoteFalseBindsLoopback(t *testing.T) {
	s := &AppSettings{ListenRemote: false}
	if got := s.ListenAddr(); got != "127.0.0.1:48596" {
		t.Fatalf("got %q, want 127.0.0.1:48596", got)
	}
}

func TestListenRemoteTrueBindsAllInterfaces(t *testing.T) {
	s := &AppSettings{ListenRemote: true}
	if got := s.ListenAddr(); got != "0.0.0.0:48596" {
		t.Fatalf("got %q, want 0.0.0.0:48596", got)
	}
}

func TestNormalizeListenRangeFallsBackToLocalWithoutToken(t *testing.T) {
	s := &AppSettings{ListenRemote: true, AccessToken: ""}
	if !s.NormalizeListenRange() {
		t.Fatal("expected a normalization change when token is missing")
	}
	if s.ListenRemote {
		t.Fatal("expected ListenRemote to fall back to false")
	}
}

func TestNormalizeListenRangeKeepsRemoteWithToken(t *testing.T) {
	s := &AppSettings{ListenRemote: true, AccessToken: "secret"}
	if s.NormalizeListenRange() {
		t.Fatal("expected no normalization change when token is set")
	}
	if !s.ListenRemote {
		t.Fatal("expected ListenRemote to stay true")
	}
}

func TestNormalizeListenRangeKeepsLocalWithoutToken(t *testing.T) {
	s := &AppSettings{ListenRemote: false, AccessToken: ""}
	if s.NormalizeListenRange() {
		t.Fatal("expected no normalization change for local mode")
	}
}

func TestLoadSettingsFillsMissingNewKeys(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "settings.yml")
	if err := os.WriteFile(path, []byte("language: zh-CN\n"), 0644); err != nil {
		t.Fatal(err)
	}

	settings, err := loadSettingsFromFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if settings.ListenRemote != false {
		t.Fatalf("listen_remote not filled, got %v", settings.ListenRemote)
	}
	if settings.AccessToken != "" {
		t.Fatalf("access_token not filled, got %q", settings.AccessToken)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	if !strings.Contains(text, "listen_remote") {
		t.Fatalf("settings file missing listen_remote: %s", text)
	}
	if !strings.Contains(text, "access_token") {
		t.Fatalf("settings file missing access_token: %s", text)
	}
}

func TestSettingsPreservesServerChanMaxSendKey(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "settings.yml")
	wantKey := "scx-12345-AbCdEfGhIjKlMnOpQrStUvWx"

	if err := saveSettingsToFile(path, &AppSettings{
		ServerChanSendKey: wantKey,
	}); err != nil {
		t.Fatalf("saveSettingsToFile failed: %v", err)
	}

	loaded, err := loadSettingsFromFile(path)
	if err != nil {
		t.Fatalf("loadSettingsFromFile failed: %v", err)
	}
	if loaded.ServerChanSendKey != wantKey {
		t.Fatalf("ServerChanSendKey = %q, want %q", loaded.ServerChanSendKey, wantKey)
	}
}

func TestLoadSettingsDefaultsCloseActionToAsk(t *testing.T) {
	for name, content := range map[string]string{
		"missing key":   "language: zh-CN\n",
		"unknown value": "close_action: minimise\n",
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "settings.yml")
			if err := os.WriteFile(path, []byte(content), 0644); err != nil {
				t.Fatal(err)
			}
			settings, err := loadSettingsFromFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if settings.CloseAction != CloseActionAsk {
				t.Fatalf("got %q, want %q", settings.CloseAction, CloseActionAsk)
			}
		})
	}
}

func TestLoadSettingsKeepsSavedCloseAction(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.yml")
	if err := os.WriteFile(path, []byte("close_action: quit\n"), 0644); err != nil {
		t.Fatal(err)
	}
	settings, err := loadSettingsFromFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if settings.CloseAction != CloseActionQuit {
		t.Fatalf("got %q, want %q", settings.CloseAction, CloseActionQuit)
	}
}

func TestUpdateSettingsValidatesCloseAction(t *testing.T) {
	original := settingsFilePath
	settingsFilePath = filepath.Join(t.TempDir(), "settings.yml")
	defer func() { settingsFilePath = original }()

	invalid := "minimise"
	if err := UpdateSettings(&ReqUpdateSettings{CloseAction: &invalid}); err == nil {
		t.Fatal("expected an unknown close action to be rejected")
	}
	settings, err := LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.CloseAction != CloseActionAsk {
		t.Fatalf("rejected update changed the preference to %q", settings.CloseAction)
	}

	valid := CloseActionBackground
	if err := UpdateSettings(&ReqUpdateSettings{CloseAction: &valid}); err != nil {
		t.Fatal(err)
	}
	settings, err = LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.CloseAction != CloseActionBackground {
		t.Fatalf("got %q, want %q", settings.CloseAction, CloseActionBackground)
	}
}
