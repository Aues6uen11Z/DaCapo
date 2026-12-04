//go:build windows

package utils

import (
	"errors"
	"fmt"
	"os"
	"syscall"

	"golang.org/x/sys/windows/registry"
)

const (
	autoStartValueName = "DaCapo"
	runKeyPath         = `Software\Microsoft\Windows\CurrentVersion\Run`
)

// SetAutoStart maintains the per-user HKCU Run entry that launches DaCapo at
// logon. enable=false removes the entry; a missing entry counts as removed.
func SetAutoStart(enable bool) error {
	key, err := registry.OpenKey(registry.CURRENT_USER, runKeyPath, registry.QUERY_VALUE|registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()

	if !enable {
		if err := key.DeleteValue(autoStartValueName); err != nil && !errors.Is(err, syscall.ERROR_FILE_NOT_FOUND) {
			return err
		}
		return nil
	}

	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return key.SetStringValue(autoStartValueName, fmt.Sprintf(`"%s"`, exe))
}
