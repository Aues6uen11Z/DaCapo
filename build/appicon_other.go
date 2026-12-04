//go:build !darwin

package build

import _ "embed"

// AppIcon is the original project icon used outside macOS.
//
//go:embed appicon.png
var AppIcon []byte
