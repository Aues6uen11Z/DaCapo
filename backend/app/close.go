package app

import (
	"fmt"
	"sync"
	"time"

	"dacapo/backend/model"
	"dacapo/backend/utils"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// CloseAskEvent is emitted to the frontend when the user must be asked what
// closing the window should do.
const CloseAskEvent = "close:ask"

// ResolveClose actions. "cancel" keeps the window open and saves nothing.
const (
	CloseResolveBackground = model.CloseActionBackground
	CloseResolveQuit       = model.CloseActionQuit
	CloseResolveCancel     = "cancel"
)

// closePromptTimeout releases a prompt the frontend never answered, for
// example when the webview has not loaded yet, so closing is not blocked.
const closePromptTimeout = 10 * time.Second

// closeGate allows one close prompt at a time so repeated close requests do
// not stack dialogs.
type closeGate struct {
	mu      sync.Mutex
	pending bool
	timer   *time.Timer
}

// ask reports whether the caller should show the prompt now.
func (g *closeGate) ask() bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.pending {
		return false
	}
	g.pending = true
	g.timer = time.AfterFunc(closePromptTimeout, g.release)
	return true
}

// release lets the next close request prompt again.
func (g *closeGate) release() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
	g.pending = false
}

var closePrompt closeGate

// CloseRequest resolves a close request on Windows. The caption button,
// Alt+F4 and the taskbar close command all reach the same WindowClosing hook,
// which must apply the returned action itself: CloseActionBackground,
// CloseActionQuit, or "" when the window stays open because the user is asked.
func CloseRequest() string {
	settings, err := model.LoadSettings()
	if err != nil {
		utils.Logger.Warn("Failed to load settings for close request:", err)
	}
	switch settings.CloseAction {
	case model.CloseActionBackground, model.CloseActionQuit:
		return settings.CloseAction
	}
	if closePrompt.ask() {
		application.Get().Event.Emit(CloseAskEvent)
	}
	return ""
}

// ResolveClose applies the user's answer to the close prompt. The frontend
// saves the chosen preference before calling this.
func (a *App) ResolveClose(action string) error {
	closePrompt.release()
	switch action {
	case CloseResolveCancel:
		return nil
	case CloseResolveBackground:
		if window, ok := application.Get().Window.GetByName("main"); ok {
			window.Hide()
		}
		return nil
	case CloseResolveQuit:
		// Quit runs the regular Wails shutdown, including ServiceShutdown.
		go application.Get().Quit()
		return nil
	}
	return fmt.Errorf("unknown close action %q", action)
}
