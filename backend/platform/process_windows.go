package platform

import (
	"fmt"
	"os/exec"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func ConfigureGitCommand(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}

func ConfigureTaskCommand(cmd *exec.Cmd) {
	const createNoWindow = 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
}

type TaskProcess struct {
	job windows.Handle
}

func StartTaskCommand(cmd *exec.Cmd) (*TaskProcess, error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, fmt.Errorf("create task job: %w", err)
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
	info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	_, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info)))
	if err != nil {
		windows.CloseHandle(job)
		return nil, fmt.Errorf("configure task job: %w", err)
	}
	ConfigureTaskCommand(cmd)
	if err := cmd.Start(); err != nil {
		windows.CloseHandle(job)
		return nil, err
	}
	process, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid))
	if err == nil {
		err = windows.AssignProcessToJobObject(job, process)
		windows.CloseHandle(process)
	}
	if err != nil {
		killErr := cmd.Process.Kill()
		windows.CloseHandle(job)
		return nil, fmt.Errorf("assign task to job: %w (stop process: %v)", err, killErr)
	}
	return &TaskProcess{job: job}, nil
}

// Close preserves surviving children on completion and kills them on cancellation.
func (p *TaskProcess) Close(terminate bool) error {
	if !terminate {
		info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
		if _, err := windows.SetInformationJobObject(p.job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
			return fmt.Errorf("release task job: %w", err)
		}
	}
	return windows.CloseHandle(p.job)
}
