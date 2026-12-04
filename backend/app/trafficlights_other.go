//go:build !darwin

package app

// TrafficLightRect is only meaningful on macOS; other platforms draw their own
// caption buttons and report the zero value.
func (a *App) TrafficLightRect() TrafficLightRect {
	return TrafficLightRect{}
}
