package build

import _ "embed"

// AppIcon is the macOS app icon used by Wails for the Dock.
//
//go:embed darwin/appicon.png
var AppIcon []byte
