//go:build !windows

package platform

import "os/exec"

func ConfigureGitCommand(*exec.Cmd) {}

func ConfigureTaskCommand(*exec.Cmd) {}
