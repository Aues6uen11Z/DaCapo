//go:build !windows

package platform

import (
	"errors"
	"os/exec"
	"syscall"
	"time"
)

func ConfigureGitCommand(*exec.Cmd) {}

func ConfigureTaskCommand(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

type TaskProcess struct {
	pid int
}

func StartTaskCommand(cmd *exec.Cmd) (*TaskProcess, error) {
	ConfigureTaskCommand(cmd)
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &TaskProcess{pid: cmd.Process.Pid}, nil
}

// Close terminates the process group only when cancellation was requested.
func (p *TaskProcess) Close(terminate bool) error {
	if !terminate {
		return nil
	}
	// Retry while the group exists, with a bound for unreaped zombies.
	for i := 0; i < 10; i++ {
		err := syscall.Kill(-p.pid, syscall.SIGKILL)
		if errors.Is(err, syscall.ESRCH) {
			return nil
		}
		if err != nil {
			return err
		}
		time.Sleep(10 * time.Millisecond)
	}
	return nil
}
