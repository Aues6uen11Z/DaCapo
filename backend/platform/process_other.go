//go:build !windows

package platform

import (
	"errors"
	"os/exec"
	"syscall"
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
	err := syscall.Kill(-p.pid, syscall.SIGKILL)
	if errors.Is(err, syscall.ESRCH) {
		return nil
	}
	return err
}
