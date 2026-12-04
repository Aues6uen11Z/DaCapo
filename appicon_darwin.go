package main

import _ "embed"

// macOS shows this icon in the Dock at runtime (Wails calls setApplicationIconImage),
// so it is the white rounded-rect tile rather than the plain logo used elsewhere.
//
//go:embed build/darwin/appicon.png
var icon []byte
