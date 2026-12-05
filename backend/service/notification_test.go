package service

import (
	"bytes"
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"go.uber.org/zap"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func setupTestLogger(t *testing.T) {
	t.Helper()
	prev := utils.Logger
	utils.Logger = zap.NewNop().Sugar()
	t.Cleanup(func() {
		utils.Logger = prev
	})
}

func sampleSchedulerResult() *model.SchedulerResult {
	return &model.SchedulerResult{
		Success:      true,
		SuccessCount: 1,
		FailedCount:  0,
		TotalCount:   1,
		Results: []model.InstanceResult{
			{
				Name:    "demo-instance",
				Success: true,
			},
		},
	}
}

func TestNotificationService_SendSchedulerNotification_RoutesBySendKey(t *testing.T) {
	setupTestLogger(t)

	cases := []struct {
		name        string
		sendKey     string
		wantURL     string
		wantMethod  string
		wantTitle   string
		wantDespSub string
	}{
		{
			name:        "ServerChan Max preserves mixed case",
			sendKey:     "scx-12345-AbCdEfGhIjKlMnOpQrStUvWx",
			wantURL:     "https://12345.max.ft07.com/scx-12345-AbCdEfGhIjKlMnOpQrStUvWx.send",
			wantMethod:  http.MethodPost,
			wantTitle:   "DaCapo运行成功 (1/1)",
			wantDespSub: "demo-instance",
		},
		{
			name:        "ServerChan 3 routes by numeric uid",
			sendKey:     "sctp12345tAbCdEf",
			wantURL:     "https://12345.push.ft07.com/send/sctp12345tAbCdEf.send",
			wantMethod:  http.MethodPost,
			wantTitle:   "DaCapo运行成功 (1/1)",
			wantDespSub: "demo-instance",
		},
		{
			name:        "ServerChan Turbo routes to sctapi",
			sendKey:     "SCT12345TAbCdEf",
			wantURL:     "https://sctapi.ftqq.com/SCT12345TAbCdEf.send",
			wantMethod:  http.MethodPost,
			wantTitle:   "DaCapo运行成功 (1/1)",
			wantDespSub: "demo-instance",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			prevTransport := http.DefaultTransport
			t.Cleanup(func() {
				http.DefaultTransport = prevTransport
			})

			var (
				called     int
				gotMethod  string
				gotURL     string
				gotCT      string
				gotPayload map[string]any
			)

			http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
				called++
				gotMethod = req.Method
				gotURL = req.URL.String()
				gotCT = req.Header.Get("Content-Type")

				bodyBytes, err := io.ReadAll(req.Body)
				if err != nil {
					t.Fatalf("failed to read request body: %v", err)
				}
				if err := json.Unmarshal(bodyBytes, &gotPayload); err != nil {
					t.Fatalf("request body is not valid JSON (%q): %v", string(bodyBytes), err)
				}

				respBody := `{"code":0,"message":"success","data":{"pushid":"1"}}`
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(bytes.NewBufferString(respBody)),
					Request:    req,
				}, nil
			})

			svc := NewNotificationService(tc.sendKey)
			if err := svc.SendSchedulerNotification(sampleSchedulerResult()); err != nil {
				t.Fatalf("SendSchedulerNotification returned unexpected error: %v", err)
			}

			if called != 1 {
				t.Fatalf("expected 1 HTTP request, got %d", called)
			}
			if gotMethod != tc.wantMethod {
				t.Errorf("method = %q, want %q", gotMethod, tc.wantMethod)
			}
			if gotURL != tc.wantURL {
				t.Errorf("url = %q, want %q", gotURL, tc.wantURL)
			}
			if !strings.Contains(strings.ToLower(gotCT), "application/json") {
				t.Errorf("Content-Type = %q, want application/json", gotCT)
			}
			if gotTitle, _ := gotPayload["title"].(string); gotTitle != tc.wantTitle {
				t.Errorf("payload title = %q, want %q", gotTitle, tc.wantTitle)
			}
			if gotDesp, _ := gotPayload["desp"].(string); !strings.Contains(gotDesp, tc.wantDespSub) {
				t.Errorf("payload desp = %q, want substring %q", gotDesp, tc.wantDespSub)
			}
		})
	}
}

func TestNotificationService_SendSchedulerNotification_RejectsInvalidMaxKey(t *testing.T) {
	setupTestLogger(t)

	invalidKeys := []string{
		"scx-0-abc",
		"scx-abc-def",
		"scx-1-",
		"scx-1",
	}

	for _, badKey := range invalidKeys {
		t.Run(badKey, func(t *testing.T) {
			prevTransport := http.DefaultTransport
			t.Cleanup(func() {
				http.DefaultTransport = prevTransport
			})

			called := 0
			http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
				called++
				t.Errorf("unexpected HTTP request for invalid key: %s %s", req.Method, req.URL.String())
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(bytes.NewBufferString(`{"code":0,"message":"ok"}`)),
					Request:    req,
				}, nil
			})

			svc := NewNotificationService(badKey)
			err := svc.SendSchedulerNotification(sampleSchedulerResult())
			if err == nil {
				t.Fatalf("expected error for invalid ServerChan Max key %q, got nil", badKey)
			}
			if called != 0 {
				t.Fatalf("expected 0 HTTP requests (no fallback to sctapi.ftqq.com), got %d", called)
			}
			if strings.Contains(err.Error(), badKey) {
				t.Errorf("error message must not leak raw sendkey, got: %q", err.Error())
			}
		})
	}
}

func TestNotificationService_SendSchedulerNotification_EmptyKeySkips(t *testing.T) {
	setupTestLogger(t)

	prevTransport := http.DefaultTransport
	t.Cleanup(func() {
		http.DefaultTransport = prevTransport
	})

	called := 0
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		called++
		return nil, nil
	})

	svc := NewNotificationService("")
	if err := svc.SendSchedulerNotification(sampleSchedulerResult()); err != nil {
		t.Fatalf("expected nil error for empty key, got: %v", err)
	}
	if called != 0 {
		t.Fatalf("expected 0 HTTP requests for empty key, got %d", called)
	}
}
