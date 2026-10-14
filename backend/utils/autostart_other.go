//go:build !windows

package utils

// SetAutoStart is a no-op on platforms without a supported auto start mechanism.
func SetAutoStart(_ bool) error {
	return nil
}
