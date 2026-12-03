package platform

import (
	"os/exec"
	"syscall"
)

var setThreadExecutionState = syscall.NewLazyDLL("kernel32.dll").NewProc("SetThreadExecutionState")

func WakeScreen() error {
	const displayRequired = 0x00000002
	ret, _, err := setThreadExecutionState.Call(displayRequired)
	if ret == 0 {
		return err
	}
	return nil
}

func OpenPath(path string) error {
	cmd := exec.Command("explorer.exe", path)
	if err := cmd.Start(); err != nil {
		return err
	}
	// Explorer can report a nonzero exit status after opening the path.
	_ = cmd.Wait()
	return nil
}

func Hibernate() error {
	return exec.Command("shutdown", "/h", "/f").Run()
}

func Shutdown() error {
	return exec.Command("shutdown", "/s", "/t", "10", "/f").Run()
}
