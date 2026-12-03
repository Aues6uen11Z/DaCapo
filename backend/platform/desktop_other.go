//go:build !windows

package platform

import (
	"errors"
	"os/exec"
	"runtime"
)

func WakeScreen() error { return nil }

func OpenPath(path string) error {
	switch runtime.GOOS {
	case "linux":
		return exec.Command("xdg-open", path).Run()
	case "darwin":
		return exec.Command("open", path).Run()
	default:
		return errors.ErrUnsupported
	}
}

func Hibernate() error { return errors.ErrUnsupported }

func Shutdown() error {
	switch runtime.GOOS {
	case "linux", "darwin":
		return exec.Command("sudo", "shutdown", "-h", "+1").Run()
	default:
		return errors.ErrUnsupported
	}
}
