package app

import (
	"dacapo/backend/utils"
	"errors"
)

// runPowerAction runs a platform power action and logs the outcome. Actions
// that the current OS does not support are reported as a warning, not an error.
func runPowerAction(action string, run func() error) {
	utils.Logger.Infof("Initiating system %s...", action)
	err := run()
	if errors.Is(err, errors.ErrUnsupported) {
		utils.Logger.Warnf("System %s is not supported on this operating system", action)
	} else if err != nil {
		utils.Logger.Errorf("System %s failed: %v", action, err)
	}
}
