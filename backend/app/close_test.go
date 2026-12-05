package app

import (
	"testing"
	"time"
)

func TestCloseGateAllowsOnePromptAtATime(t *testing.T) {
	var g closeGate
	if !g.ask() {
		t.Fatal("expected the first close request to prompt")
	}
	if g.ask() {
		t.Fatal("expected a repeated close request not to stack a second prompt")
	}
	g.release()
	if !g.ask() {
		t.Fatal("expected a prompt again after the answer")
	}
}

func TestCloseGateReleasesWhenFrontendNeverAnswers(t *testing.T) {
	var g closeGate
	if !g.ask() {
		t.Fatal("expected the first close request to prompt")
	}
	deadline := time.Now().Add(closePromptTimeout + 5*time.Second)
	for g.ask() {
		if time.Now().After(deadline) {
			t.Fatal("prompt was never released after the frontend went silent")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestResolveCloseRejectsUnknownAction(t *testing.T) {
	closePrompt.release()
	if !closePrompt.ask() {
		t.Fatal("expected the first close request to prompt")
	}
	// An unknown answer must not leave the gate held.
	if err := NewApp().ResolveClose("minimise"); err == nil {
		t.Fatal("expected an unknown close action to be rejected")
	}
	if !closePrompt.ask() {
		t.Fatal("expected the prompt to be released after an unknown answer")
	}
	closePrompt.release()
}
