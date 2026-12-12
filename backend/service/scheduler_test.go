package service

import (
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"dacapo/backend/model"
	"dacapo/backend/utils"

	"github.com/gorilla/websocket"
	"github.com/robfig/cron/v3"
	orderedmap "github.com/wk8/go-ordered-map/v2"
	"go.uber.org/zap"
)

// setupSchedulerServiceTest points the database and the log directory at a
// temporary directory. Nothing in these tests reaches the user's instances.
func setupSchedulerServiceTest(t *testing.T) *SchedulerService {
	t.Chdir(t.TempDir())
	utils.Logger = zap.NewNop().Sugar()
	model.InitDB()
	// The scheduler is a process-wide singleton. A fresh database holds no
	// instance, so this sync drops the queues left behind by an earlier test.
	model.GetScheduler()
	return &SchedulerService{wsService: &WebSocketService{}}
}

type seedTask struct {
	name     string
	active   bool
	priority uint
	command  string
}

// seedInstance saves an instance with the given tasks through the regular
// creation path, so the database holds the same shape as a real instance.
func seedInstance(t *testing.T, name string, tasks ...seedTask) {
	t.Helper()
	menu := orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, model.ItemConf]]]()
	for _, task := range tasks {
		base := orderedmap.New[string, *orderedmap.OrderedMap[string, model.ItemConf]]()
		items := orderedmap.New[string, model.ItemConf]()
		items.Set("active", model.ItemConf{Value: task.active})
		items.Set("priority", model.ItemConf{Value: task.priority})
		items.Set("command", model.ItemConf{Value: task.command})
		base.Set("_Base", items)
		menu.Set(task.name, base)
	}
	tpl := &model.TemplateConf{OM: orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, model.ItemConf]]]]()}
	tpl.OM.Set("Jobs", menu)

	var ist model.InstanceInfo
	if err := ist.Create(name, "tpl", tpl); err != nil {
		t.Fatalf("create instance %s: %v", name, err)
	}
	if err := ist.UpdateField("ready", true); err != nil {
		t.Fatalf("mark instance %s ready: %v", name, err)
	}
}

// TestHelperProcess is the harmless task command used by these tests: it is
// this test binary started with DACAPO_TEST_HELPER_PROCESS set, and it appends
// the task name to a marker file, optionally sleeps, then exits with a code.
func TestHelperProcess(t *testing.T) {
	if os.Getenv("DACAPO_TEST_HELPER_PROCESS") != "1" {
		return
	}
	args := os.Args
	sep := slices.Index(args, "--")
	if sep < 0 || len(args) < sep+4 {
		os.Exit(2)
	}
	marker, task := args[sep+1], args[sep+2]
	var sleepMS, exitCode int
	fmt.Sscan(args[sep+3], &sleepMS)
	fmt.Sscan(args[sep+4], &exitCode)

	f, err := os.OpenFile(marker, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0644)
	if err != nil {
		os.Exit(3)
	}
	fmt.Fprintln(f, task)
	f.Close()
	time.Sleep(time.Duration(sleepMS) * time.Millisecond)
	os.Exit(exitCode)
}

// helperCommand builds the command for a task that records itself in marker.
func helperCommand(t *testing.T, marker, task string, sleepMS, exitCode int) string {
	t.Helper()
	// Task commands inherit the environment of the app, which is this test process.
	t.Setenv("DACAPO_TEST_HELPER_PROCESS", "1")
	exe, err := os.Executable()
	if err != nil {
		t.Fatalf("test binary: %v", err)
	}
	return fmt.Sprintf("%s -test.run=^TestHelperProcess$ -- %s %s %d %d", exe, marker, task, sleepMS, exitCode)
}

// runs returns the task names recorded in marker, in the order they ran.
func runs(t *testing.T, marker string) []string {
	t.Helper()
	data, err := os.ReadFile(marker)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		t.Fatalf("read marker: %v", err)
	}
	var names []string
	for _, line := range strings.Split(strings.TrimSpace(string(data)), "\n") {
		if line != "" {
			names = append(names, line)
		}
	}
	return names
}

func checkQueue(t *testing.T, name string, waiting, stopped []string) {
	t.Helper()
	tm := model.GetScheduler().GetTaskManager(name)
	if tm == nil {
		t.Fatalf("no task manager for %s", name)
	}
	if !slices.Equal(tm.Queue.Waiting, waiting) || !slices.Equal(tm.Queue.Stopped, stopped) {
		t.Fatalf("%s queue = waiting %v stopped %v, want waiting %v stopped %v", name, tm.Queue.Waiting, tm.Queue.Stopped, waiting, stopped)
	}
}

func instanceStatus(name string) string {
	if tm := model.GetScheduler().GetTaskManager(name); tm != nil {
		return tm.Status
	}
	return ""
}

// waitForStatus polls the in-memory status, which the run loop updates from
// another goroutine.
func waitForStatus(t *testing.T, name, status string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for instanceStatus(name) != status {
		if time.Now().After(deadline) {
			t.Fatalf("%s status = %q, want %q", name, instanceStatus(name), status)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// wsClient opens a WebSocket client like the frontend's and returns the
// messages it receives. It returns once the client is registered, so a
// broadcast made afterwards reaches it.
func wsClient(t *testing.T) <-chan map[string]any {
	t.Helper()
	messages := make(chan map[string]any, 64)
	registered := make(chan struct{})
	handlerDone := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer close(handlerDone)
		conn, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		utils.GetWSManager().RegisterClient(conn)
		defer utils.GetWSManager().RemoveClient(conn)
		close(registered)
		// Keep the connection open until the client goes away.
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				return
			}
		}
	}))
	client, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		server.Close()
		t.Fatalf("dial: %v", err)
	}
	t.Cleanup(func() {
		client.Close()
		server.Close()
		// The handler logs when it unregisters, so let it finish before the
		// next test replaces the logger.
		select {
		case <-handlerDone:
		case <-time.After(5 * time.Second):
			t.Error("the WebSocket handler did not exit")
		}
	})
	go func() {
		for {
			var message map[string]any
			if client.ReadJSON(&message) != nil {
				return
			}
			messages <- message
		}
	}()
	select {
	case <-registered:
	case <-time.After(5 * time.Second):
		t.Fatal("the client was never registered")
	}
	return messages
}

func TestSchedulerServiceResetQueues(t *testing.T) {
	t.Run("pushes the rebuilt queue and state to the clients", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		seedInstance(t, "demo", seedTask{"low", true, 30, "echo low"}, seedTask{"off", false, 22, "echo off"}, seedTask{"high", true, 26, "echo high"})
		model.GetScheduler().UpdateQueue(map[string]model.TaskQueue{"demo": {Stopped: []string{"high", "low", "off"}}})

		messages := wsClient(t)
		if err := svc.ResetQueues([]string{"demo"}); err != nil {
			t.Fatalf("reset: %v", err)
		}

		var gotState, gotQueue bool
		for !gotState || !gotQueue {
			select {
			case message := <-messages:
				if message["instance_name"] != "demo" {
					t.Fatalf("message for another instance: %v", message)
				}
				switch message["type"] {
				case "state":
					if gotState || message["state"] != model.StatusPending {
						t.Fatalf("unexpected state message: %v", message)
					}
					gotState = true
				case "queue":
					queue := message["queue"].(map[string]any)
					waiting, _ := queue["waiting"].([]any)
					if gotQueue || len(waiting) != 2 || waiting[0] != "high" || waiting[1] != "low" {
						t.Fatalf("unexpected queue message: %v", message)
					}
					gotQueue = true
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("no reset notification: state %v queue %v", gotState, gotQueue)
			}
		}
	})

	t.Run("refuses while a task is running and leaves the round alone", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"slow", true, 29, helperCommand(t, marker, "slow", 5000, 0)},
			seedTask{"next", true, 30, helperCommand(t, marker, "next", 0, 0)},
		)

		done := make(chan model.InstanceResult, 1)
		go func() { done <- svc.startOne("demo", nil, nil) }()
		// The round has taken the first task; wait until it has recorded itself,
		// so a stop cannot cut it short.
		waitRuns(t, marker, 1)

		err := svc.ResetQueues([]string{"demo"})
		if err == nil {
			t.Fatal("reset succeeded while a task was running")
		}
		checkQueue(t, "demo", []string{"next"}, nil)

		// The user stops the round; the reset itself never stops anything.
		svc.stopOne("demo", nil)
		if result := <-done; result.Error != "Manually stopped" {
			t.Fatalf("round result = %+v, want a manual stop", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow"}) {
			t.Fatalf("runs = %v, want only the task that was already running", got)
		}
	})
}

func TestStartOneRounds(t *testing.T) {
	t.Run("a finished round stays in the queue and the next start prepares a new round", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"off", false, 22, helperCommand(t, marker, "off", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)

		// First round: active tasks run by priority, the disabled one never does.
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("first round failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"high", "low"}) {
			t.Fatalf("runs after the first round = %v, want [high low]", got)
		}
		// The finished round is kept: finished tasks are appended after the tasks
		// that were already stopped, and nothing runs again by itself.
		checkQueue(t, "demo", nil, []string{"off", "high", "low"})
		if got := runs(t, marker); !slices.Equal(got, []string{"high", "low"}) {
			t.Fatalf("runs after the first round = %v, want [high low]", got)
		}

		// The next start prepares the queue first, so the same tasks run again.
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("second round failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"high", "low", "high", "low"}) {
			t.Fatalf("runs after the second round = %v, want the round repeated", got)
		}
		checkQueue(t, "demo", nil, []string{"off", "high", "low"})
	})

	t.Run("a manual start of all instances prepares the next round as well", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"a", true, 30, helperCommand(t, marker, "a", 0, 0)})
		states := wsClient(t)

		for round := 1; round <= 2; round++ {
			svc.StartAll()
			waitRoundEnd(t, states)
			want := []string{"a"}
			if round == 2 {
				want = []string{"a", "a"}
			}
			if got := runs(t, marker); !slices.Equal(got, want) {
				t.Fatalf("runs after round %d = %v, want %v", round, got, want)
			}
		}
	})

	t.Run("a manual start keeps the queue the user arranged after a round", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"a", true, 29, helperCommand(t, marker, "a", 0, 0)},
			seedTask{"b", true, 30, helperCommand(t, marker, "b", 0, 0)},
		)
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("first round failed: %+v", result)
		}

		// The user drags one finished task back to waiting and starts again.
		model.GetScheduler().UpdateQueue(map[string]model.TaskQueue{"demo": {Waiting: []string{"b"}, Stopped: []string{"a"}}})
		// StartOne is the entry the run button and the tray use.
		svc.StartOne("demo")
		waitRunsWithin(t, marker, 3, 30*time.Second)
		waitForStatus(t, "demo", model.StatusPending)
		if got := runs(t, marker); !slices.Equal(got, []string{"a", "b", "b"}) {
			t.Fatalf("runs after a manual start = %v, want only the task the user put back", got)
		}
	})

	t.Run("a queue the user emptied after a round stays empty", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"a", true, 30, helperCommand(t, marker, "a", 0, 0)})
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("first round failed: %+v", result)
		}

		// The user leaves the finished task stopped, which is an arrangement as well.
		model.GetScheduler().UpdateQueue(map[string]model.TaskQueue{"demo": {Stopped: []string{"a"}}})
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("second round failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"a"}) {
			t.Fatalf("runs after the user emptied the queue = %v, want no new run", got)
		}
	})

	t.Run("a manual stop is continued with the remaining queue", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"slow", true, 29, helperCommand(t, marker, "slow", 5000, 0)},
			seedTask{"next", true, 30, helperCommand(t, marker, "next", 0, 0)},
		)

		// The user stops the round during its first task.
		done := make(chan model.InstanceResult, 1)
		go func() { done <- svc.startOne("demo", nil, nil) }()
		waitRuns(t, marker, 1)
		svc.stopOne("demo", nil)
		if result := <-done; result.Error != "Manually stopped" {
			t.Fatalf("round result = %+v, want a manual stop", result)
		}
		checkQueue(t, "demo", []string{"next"}, []string{"slow"})

		// The next start runs what is left of the round, it does not start over.
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("continued round failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow", "next"}) {
			t.Fatalf("runs after the manual stop = %v, want only the task that was still waiting", got)
		}
		// That round ran to its end, so the start after it is a new round.
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("next round failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow", "next", "slow", "next"}) {
			t.Fatalf("runs after the continued round = %v, want a whole new round", got)
		}
	})

	t.Run("a failed round keeps its queue for a manual retry and the next scheduled round tries again", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"bad", true, 29, helperCommand(t, marker, "bad", 0, 1)},
			seedTask{"later", true, 30, helperCommand(t, marker, "later", 0, 0)},
		)

		if result := svc.startOne("demo", nil, nil); result.Success {
			t.Fatal("the failing task was reported as a success")
		}
		waitForStatus(t, "demo", model.StatusFailed)
		// The failed task is stopped like after any failure, the rest is still waiting.
		checkQueue(t, "demo", []string{"later"}, []string{"bad"})

		// A manual retry keeps that queue: it runs what was still waiting and
		// leaves the failed task stopped. The reset button is the way to run it again.
		if result := svc.startOne("demo", nil, nil); !result.Success {
			t.Fatalf("manual retry failed: %+v", result)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"bad", "later"}) {
			t.Fatalf("runs after the manual retry = %v, want only the task that was still waiting", got)
		}

		// A scheduled round is a new round: it tries the enabled tasks again.
		reservation, err := svc.Reserve([]string{"demo"})
		if err != nil {
			t.Fatalf("reserve: %v", err)
		}
		if result := svc.startOne("demo", reservation, nil); result.Success {
			t.Fatal("the failing task was reported as a success by the scheduled round")
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"bad", "later", "bad"}) {
			t.Fatalf("runs after the scheduled round = %v, want the failed task tried again first", got)
		}
		if status := instanceStatus("demo"); status != model.StatusFailed {
			t.Fatalf("status after the failed scheduled round = %q, want failed", status)
		}
	})
}

// waitRoundEnd returns once the scheduler tells its clients that the round
// it started has ended.
func waitRoundEnd(t *testing.T, states <-chan map[string]any) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for {
		select {
		case message := <-states:
			if message["type"] == "state" && message["instance_name"] == "" && message["state"] == model.StatusPending {
				return
			}
		case <-time.After(time.Until(deadline)):
			t.Fatal("the scheduler round did not finish")
		}
	}
}

// waitRuns returns once the marker holds at least n recorded tasks.
func waitRuns(t *testing.T, marker string, n int) {
	t.Helper()
	waitRunsWithin(t, marker, n, 10*time.Second)
}

// waitRunsWithin is waitRuns with its own deadline, for rounds that need
// several task processes to start.
func waitRunsWithin(t *testing.T, marker string, n int, within time.Duration) {
	t.Helper()
	deadline := time.Now().Add(within)
	for len(runs(t, marker)) < n {
		if time.Now().After(deadline) {
			t.Fatalf("runs = %v, want at least %d", runs(t, marker), n)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestScheduledRunStart(t *testing.T) {
	t.Run("the scheduler entry keeps the finished round and prepares the next one by itself", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"off", false, 22, helperCommand(t, marker, "off", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)
		scheduler := model.GetScheduler()
		states := wsClient(t)
		run := &ScheduledRun{}
		// What the scheduler cron does when it fires.
		start := func(reservation *model.Reservation) {
			scheduler.SetAutoClose(true)
			svc.StartAllReserved(reservation)
		}

		if !run.Start(svc, []string{"demo"}, start) {
			t.Fatal("the first scheduled round did not start")
		}
		waitRoundEnd(t, states)
		if got := runs(t, marker); !slices.Equal(got, []string{"high", "low"}) {
			t.Fatalf("runs after the first round = %v, want [high low]", got)
		}
		if !scheduler.CanAutoClose() {
			t.Fatal("a round that started did not allow the auto close")
		}
		// The finished round stays in the queue until the next one begins.
		checkQueue(t, "demo", nil, []string{"off", "high", "low"})

		// The next trigger prepares the queue and runs the round again.
		if !run.Start(svc, []string{"demo"}, start) {
			t.Fatal("the second scheduled round did not start")
		}
		waitRoundEnd(t, states)
		if got := runs(t, marker); !slices.Equal(got, []string{"high", "low", "high", "low"}) {
			t.Fatalf("runs after the second round = %v, want the round repeated without the disabled task", got)
		}
		checkQueue(t, "demo", nil, []string{"off", "high", "low"})
	})

	t.Run("the instance entry prepares every round by itself", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"a", true, 29, helperCommand(t, marker, "a", 0, 0)},
			seedTask{"b", true, 30, helperCommand(t, marker, "b", 0, 0)},
		)
		run := &ScheduledRun{}
		// What an instance cron does when it fires.
		start := func(reservation *model.Reservation) { svc.StartOneReserved(reservation, "demo") }

		var want []string
		for round := 1; round <= 3; round++ {
			if !run.Start(svc, []string{"demo"}, start) {
				t.Fatalf("scheduled round %d did not start", round)
			}
			want = append(want, "a", "b")
			if got := runs(t, marker); !slices.Equal(got, want) {
				t.Fatalf("runs after round %d = %v, want %v", round, got, want)
			}
		}
	})

	t.Run("skips the round while an instance is still running", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"slow", true, 29, helperCommand(t, marker, "slow", 5000, 0)},
			seedTask{"next", true, 30, helperCommand(t, marker, "next", 0, 0)},
		)
		scheduler := model.GetScheduler()
		scheduler.SetAutoClose(false)

		// A round from earlier is still running its first task.
		done := make(chan model.InstanceResult, 1)
		go func() { done <- svc.startOne("demo", nil, nil) }()
		waitRuns(t, marker, 1)

		started := 0
		run := &ScheduledRun{}
		start := func(*model.Reservation) {
			started++
			scheduler.SetAutoClose(true)
			svc.StartAll()
		}
		if run.Start(svc, []string{"demo"}, start) {
			t.Fatal("the scheduled round started although the instance was running")
		}
		if started != 0 {
			t.Fatalf("start was called %d times, want none", started)
		}
		if scheduler.CanAutoClose() {
			t.Fatal("a skipped round allowed the auto close")
		}
		tm := scheduler.GetTaskManager("demo")
		if tm.Queue.Running != "slow" || !slices.Equal(tm.Queue.Waiting, []string{"next"}) {
			t.Fatalf("queue = running %q waiting %v, want the running task and its queue untouched", tm.Queue.Running, tm.Queue.Waiting)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow"}) {
			t.Fatalf("runs = %v, want only the task that was already running", got)
		}

		svc.stopOne("demo", nil)
		<-done
	})

	t.Run("skips the round while the scheduler is still running", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"slow", true, 30, helperCommand(t, marker, "slow", 5000, 0)})
		scheduler := model.GetScheduler()

		// An earlier scheduler round is still in progress.
		states := wsClient(t)
		scheduler.SetAutoClose(true)
		svc.StartAll()
		waitRuns(t, marker, 1)

		started := 0
		run := &ScheduledRun{}
		if run.Start(svc, []string{"demo"}, func(*model.Reservation) { started++; svc.StartAll() }) {
			t.Fatal("the scheduled round started although the scheduler was running")
		}
		if started != 0 {
			t.Fatalf("start was called %d times, want none", started)
		}
		if !scheduler.CanAutoClose() {
			t.Fatal("the skip changed the auto close state of the running round")
		}

		svc.StopAll()
		// StopAll announces pending itself; the round then ends and announces it again.
		waitRoundEnd(t, states)
		waitRoundEnd(t, states)
	})

	t.Run("skips the round when the reservation fails for another reason", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30, "echo a"})
		scheduler := model.GetScheduler()
		scheduler.SetAutoClose(true)

		started := 0
		run := &ScheduledRun{}
		if run.Start(svc, []string{"demo", "ghost"}, func(*model.Reservation) { started++ }) {
			t.Fatal("the scheduled round started although the reservation failed")
		}
		if started != 0 {
			t.Fatalf("start was called %d times, want none", started)
		}
		if !scheduler.CanAutoClose() {
			t.Fatal("the skip changed the auto close state")
		}
	})

	t.Run("skips a trigger that arrives while the previous one is still starting", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"slow", true, 30, helperCommand(t, marker, "slow", 1000, 0)})
		run := &ScheduledRun{}
		// Counted atomically: the first round is still running when it is read.
		var started atomic.Int32
		start := func(reservation *model.Reservation) { started.Add(1); svc.StartOneReserved(reservation, "demo") }

		// The instance entry blocks in start for the whole round.
		first := make(chan bool, 1)
		go func() { first <- run.Start(svc, []string{"demo"}, start) }()
		waitRuns(t, marker, 1)

		if run.Start(svc, []string{"demo"}, start) {
			t.Fatal("a second trigger started while the first round was still running")
		}
		if got := started.Load(); got != 1 {
			t.Fatalf("start was called %d times, want once", got)
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow"}) {
			t.Fatalf("runs = %v, want one round", got)
		}
		if !<-first {
			t.Fatal("the first trigger did not start")
		}

		// The entry is free again once the first round is over, and the next
		// round is prepared by itself.
		if !run.Start(svc, []string{"demo"}, start) {
			t.Fatal("the entry stayed locked after the first round finished")
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow", "slow"}) {
			t.Fatalf("runs = %v, want the round repeated", got)
		}
	})
}

// fireScheduled triggers a scheduled entry in the background and returns the
// channel that receives whether start was called.
func fireScheduled(run *ScheduledRun, svc *SchedulerService, names []string, start func(*model.Reservation)) <-chan bool {
	done := make(chan bool, 1)
	go func() { done <- run.Start(svc, names, start) }()
	return done
}

// await returns whether the scheduled entry called start.
func await(t *testing.T, what string, done <-chan bool) bool {
	t.Helper()
	select {
	case started := <-done:
		return started
	case <-time.After(15 * time.Second):
		t.Fatalf("%s did not finish", what)
		return false
	}
}

// countRuns returns how often each task recorded itself in marker.
func countRuns(t *testing.T, marker string) map[string]int {
	t.Helper()
	counts := make(map[string]int)
	for _, task := range runs(t, marker) {
		counts[task]++
	}
	return counts
}

func TestScheduledRunReservation(t *testing.T) {
	t.Run("nothing runs or resets the instance between its reservation and the scheduled start", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"slow", true, 29, helperCommand(t, marker, "slow", 1500, 0)},
			seedTask{"next", true, 30, helperCommand(t, marker, "next", 0, 0)},
		)
		scheduler := model.GetScheduler()
		scheduler.SetAutoClose(false)
		run := &ScheduledRun{}
		scheduledStart := func(reservation *model.Reservation) { svc.StartOneReserved(reservation, "demo") }

		// The user arranged the queue so that only the second task runs next.
		scheduler.UpdateQueue(map[string]model.TaskQueue{"demo": {Waiting: []string{"next"}, Stopped: []string{"slow"}}})

		// The instance entry has reserved the instance and waits before it starts.
		reserved := make(chan struct{})
		release := make(chan struct{})
		first := fireScheduled(run, svc, []string{"demo"}, func(reservation *model.Reservation) {
			close(reserved)
			<-release
			svc.StartOneReserved(reservation, "demo")
		})
		select {
		case <-reserved:
		case <-time.After(15 * time.Second):
			t.Fatal("the scheduled entry never reserved the instance")
		}

		// A manual reset that is requested now is refused and changes nothing.
		if err := svc.ResetQueues([]string{"demo"}); !errors.Is(err, model.ErrQueueBusy) {
			t.Fatalf("reset while reserved error = %v, want ErrQueueBusy", err)
		}
		checkQueue(t, "demo", []string{"next"}, []string{"slow"})

		// The run button, the tray and the API all start through StartOne.
		svc.StartOne("demo")
		// A manual start of all instances is refused as a whole, so the round
		// it would end cannot drop the reservation of the scheduled one.
		svc.StartAll()
		if scheduler.IsRunning {
			t.Fatal("a manual start of all instances ran while a scheduled round was reserved")
		}
		if err := svc.ResetQueues([]string{"demo"}); !errors.Is(err, model.ErrQueueBusy) {
			t.Fatalf("manual reset error = %v, want ErrQueueBusy", err)
		}
		// Other cron entries cannot reserve the instance either.
		if await(t, "scheduler entry", fireScheduled(&ScheduledRun{}, svc, []string{"demo"}, func(*model.Reservation) {
			t.Error("the scheduler entry started while the instance was reserved")
		})) {
			t.Fatal("the scheduler entry started while the instance was reserved")
		}
		if await(t, "second instance entry", fireScheduled(&ScheduledRun{}, svc, []string{"demo"}, scheduledStart)) {
			t.Fatal("another instance entry started the reserved instance")
		}
		if got := runs(t, marker); len(got) != 0 {
			t.Fatalf("runs while the scheduled round was reserved = %v, want none", got)
		}
		checkQueue(t, "demo", []string{"next"}, []string{"slow"})

		close(release)
		if !await(t, "first scheduled round", first) {
			t.Fatal("the scheduled round did not start")
		}
		// A scheduled round is always a new round: it is prepared from the tasks
		// of the instance, so the arrangement is not what runs here.
		if got := runs(t, marker); !slices.Equal(got, []string{"slow", "next"}) {
			t.Fatalf("runs after the first round = %v, want the whole round in priority order", got)
		}

		// The entry is free again and the next round is prepared the same way.
		if !await(t, "second scheduled round", fireScheduled(run, svc, []string{"demo"}, scheduledStart)) {
			t.Fatal("the second scheduled round did not start")
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"slow", "next", "slow", "next"}) {
			t.Fatalf("runs after the second round = %v, want the round repeated", got)
		}
	})

	t.Run("the scheduler entry keeps every ready instance for its round", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "one",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"off", false, 22, helperCommand(t, marker, "off", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)
		seedInstance(t, "two", seedTask{"fast", true, 30, helperCommand(t, marker, "fast", 0, 0)})
		scheduler := model.GetScheduler()
		scheduler.SetAutoClose(false)
		states := wsClient(t)
		run := &ScheduledRun{}
		scheduledStart := func(reservation *model.Reservation) {
			scheduler.SetAutoClose(true)
			svc.StartAllReserved(reservation)
		}
		names := []string{"one", "two"}

		// The scheduler entry has reserved both instances and waits before it starts.
		reserved := make(chan struct{})
		release := make(chan struct{})
		first := fireScheduled(run, svc, names, func(reservation *model.Reservation) {
			close(reserved)
			<-release
			scheduler.SetAutoClose(true)
			svc.StartAllReserved(reservation)
		})
		select {
		case <-reserved:
		case <-time.After(15 * time.Second):
			t.Fatal("the scheduler entry never reserved the instances")
		}

		checkQueue(t, "one", []string{"high", "low"}, []string{"off"})
		checkQueue(t, "two", []string{"fast"}, nil)

		svc.StartOne("two")
		svc.StartAll()
		if scheduler.IsRunning {
			t.Fatal("a manual start of all instances ran while a scheduled round was reserved")
		}
		if err := svc.ResetQueues(names); !errors.Is(err, model.ErrQueueBusy) {
			t.Fatalf("manual reset error = %v, want ErrQueueBusy", err)
		}
		if await(t, "instance entry", fireScheduled(&ScheduledRun{}, svc, []string{"two"}, func(reservation *model.Reservation) {
			svc.StartOneReserved(reservation, "two")
		})) {
			t.Fatal("an instance entry started an instance reserved for the scheduler round")
		}
		if got := runs(t, marker); len(got) != 0 {
			t.Fatalf("runs while the scheduled round was reserved = %v, want none", got)
		}

		close(release)
		if !await(t, "first scheduled round", first) {
			t.Fatal("the scheduled round did not start")
		}
		waitRoundEnd(t, states)
		// Active tasks run once by priority, the disabled task never.
		want := map[string]int{"high": 1, "low": 1, "fast": 1}
		if got := countRuns(t, marker); !maps.Equal(got, want) {
			t.Fatalf("runs after the first round = %v, want %v", got, want)
		}

		// The next trigger prepares the queues and repeats the round.
		if !await(t, "second scheduled round", fireScheduled(run, svc, names, scheduledStart)) {
			t.Fatal("the second scheduled round did not start")
		}
		waitRoundEnd(t, states)
		want = map[string]int{"high": 2, "low": 2, "fast": 2}
		if got := countRuns(t, marker); !maps.Equal(got, want) {
			t.Fatalf("runs after the second round = %v, want %v", got, want)
		}

		// The reservation ended with the round, so a manual reset works again.
		if err := svc.ResetQueues(names); err != nil {
			t.Fatalf("reset after the round: %v", err)
		}
	})

	t.Run("a reservation is released when the scheduled round cannot begin", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"a", true, 30, helperCommand(t, marker, "a", 0, 0)})
		scheduler := model.GetScheduler()
		run := &ScheduledRun{}

		// An update begins after the reservation, so the round may not start.
		reserved := make(chan struct{})
		release := make(chan struct{})
		first := fireScheduled(run, svc, []string{"demo"}, func(reservation *model.Reservation) {
			close(reserved)
			<-release
			scheduler.UpdateTaskManagerStatus("demo", model.StatusUpdating)
			svc.StartOneReserved(reservation, "demo")
		})
		select {
		case <-reserved:
		case <-time.After(15 * time.Second):
			t.Fatal("the scheduled entry never reserved the instance")
		}
		close(release)
		if !await(t, "scheduled entry", first) {
			t.Fatal("start was not called")
		}
		if got := runs(t, marker); len(got) != 0 {
			t.Fatalf("runs = %v, want none while the instance is updating", got)
		}

		// The instance is free again once the update is over.
		scheduler.UpdateTaskManagerStatus("demo", model.StatusPending)
		if err := svc.ResetQueues([]string{"demo"}); err != nil {
			t.Fatalf("reset after the refused round: %v", err)
		}
		svc.StartOne("demo")
		if got := runs(t, marker); !slices.Equal(got, []string{"a"}) {
			t.Fatalf("runs after a manual start = %v, want [a]", got)
		}
		if !await(t, "next scheduled round", fireScheduled(run, svc, []string{"demo"}, func(reservation *model.Reservation) {
			svc.StartOneReserved(reservation, "demo")
		})) {
			t.Fatal("the next scheduled round did not start")
		}
		if got := runs(t, marker); !slices.Equal(got, []string{"a", "a"}) {
			t.Fatalf("runs after the next scheduled round = %v, want [a a]", got)
		}
	})
}

func TestAddSchedulerCrons(t *testing.T) {
	// scheduledInstances returns the seeded instances as the app loads them.
	scheduledInstances := func(t *testing.T) []model.InstanceInfo {
		t.Helper()
		var instances []model.InstanceInfo
		if err := model.GetAllInstances(&instances); err != nil {
			t.Fatalf("load instances: %v", err)
		}
		return instances
	}

	// setCron saves the run cron of an instance the way the config page does.
	setCron := func(t *testing.T, name, expr string) {
		t.Helper()
		var ist model.InstanceInfo
		if err := ist.GetByName(name); err != nil {
			t.Fatalf("load instance %s: %v", name, err)
		}
		if err := ist.UpdateField("cron_expr", expr); err != nil {
			t.Fatalf("set the cron of %s: %v", name, err)
		}
	}

	// waitSchedulerIdle returns once no round of all instances is running.
	waitSchedulerIdle := func(t *testing.T) {
		t.Helper()
		deadline := time.Now().Add(30 * time.Second)
		for model.GetScheduler().Running() {
			if time.Now().After(deadline) {
				t.Fatal("the scheduler round did not finish")
			}
			time.Sleep(10 * time.Millisecond)
		}
	}

	// waitInstanceIdle returns once the instance is not running a round.
	waitInstanceIdle := func(t *testing.T, name string) {
		t.Helper()
		deadline := time.Now().Add(30 * time.Second)
		for instanceStatus(name) == model.StatusRunning {
			if time.Now().After(deadline) {
				t.Fatalf("the round of %s did not finish", name)
			}
			time.Sleep(10 * time.Millisecond)
		}
	}

	// wholeRounds reports whether runs holds nothing but rounds of round.
	wholeRounds := func(runs []string, round ...string) bool {
		if len(runs)%len(round) != 0 {
			return false
		}
		for i, task := range runs {
			if task != round[i%len(round)] {
				return false
			}
		}
		return true
	}

	// runCron registers the jobs on the same cron library and registration the
	// app uses, starts it and returns the function that stops it. It also
	// stops the cron when the test ends.
	runCron := func(t *testing.T, svc *SchedulerService, cronExpr string) func() {
		t.Helper()
		c := cron.New()
		svc.AddSchedulerCrons(c, scheduledInstances(t), cronExpr)
		c.Start()
		var once sync.Once
		stop := func() {
			once.Do(func() {
				<-c.Stop().Done()
				// Global rounds finish after their cron callback returns.
				svc.roundMu.Lock()
				done := svc.roundDone
				svc.roundMu.Unlock()
				if done != nil {
					<-done
				}
			})
		}
		t.Cleanup(stop)
		return stop
	}

	t.Run("the instance cron prepares and runs a round every time it fires", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"off", false, 22, helperCommand(t, marker, "off", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)
		setCron(t, "demo", "@every 1s")

		stop := runCron(t, svc, "")
		waitRunsWithin(t, marker, 4, 30*time.Second)
		// A round keeps running after its cron job returned, so stop the cron
		// and let the round in progress finish before counting.
		stop()
		waitInstanceIdle(t, "demo")

		if got := runs(t, marker); len(got) < 4 || !wholeRounds(got, "high", "low") {
			t.Fatalf("runs = %v, want whole rounds of [high low] and never the disabled task", got)
		}
	})

	t.Run("the scheduler cron prepares and runs a round for every ready instance", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "one",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"off", false, 22, helperCommand(t, marker, "off", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)
		seedInstance(t, "two", seedTask{"fast", true, 30, helperCommand(t, marker, "fast", 0, 0)})

		stop := runCron(t, svc, "@every 1s")
		waitRunsWithin(t, marker, 4, 30*time.Second)
		stop()
		waitSchedulerIdle(t)

		got := countRuns(t, marker)
		if got["off"] != 0 || got["high"] < 2 || got["high"] != got["low"] || got["high"] != got["fast"] {
			t.Fatalf("runs = %v, want the same number of whole rounds for every active task and none for the disabled one", got)
		}
	})

	t.Run("a failed instance is tried again by the next scheduled round", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"bad", true, 30, helperCommand(t, marker, "bad", 0, 1)})
		setCron(t, "demo", "@every 1s")

		stop := runCron(t, svc, "")
		waitRunsWithin(t, marker, 2, 30*time.Second)
		stop()
		waitInstanceIdle(t, "demo")

		if got := runs(t, marker); len(got) < 2 || !wholeRounds(got, "bad") {
			t.Fatalf("runs = %v, want the failing task tried once per round", got)
		}
		// The failure is still shown after the last round.
		if status := instanceStatus("demo"); status != model.StatusFailed {
			t.Fatalf("status after the failed rounds = %q, want failed", status)
		}
	})

	t.Run("a trigger that arrives while a round runs is skipped", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo", seedTask{"slow", true, 30, helperCommand(t, marker, "slow", 3000, 0)})
		setCron(t, "demo", "@every 1s")

		// The cron fires at least twice while the first round is still running.
		stop := runCron(t, svc, "")
		time.Sleep(2500 * time.Millisecond)
		stop()
		waitRuns(t, marker, 1)
		waitInstanceIdle(t, "demo")

		if got := runs(t, marker); !slices.Equal(got, []string{"slow"}) {
			t.Fatalf("runs = %v, want only the round that was started first", got)
		}
	})

	t.Run("the instance cron and the scheduler cron never run the same instance twice at once", func(t *testing.T) {
		svc := setupSchedulerServiceTest(t)
		marker := t.TempDir() + "/runs.txt"
		seedInstance(t, "demo",
			seedTask{"low", true, 30, helperCommand(t, marker, "low", 0, 0)},
			seedTask{"high", true, 26, helperCommand(t, marker, "high", 0, 0)},
		)
		setCron(t, "demo", "@every 1s")

		stop := runCron(t, svc, "@every 1s")
		waitRunsWithin(t, marker, 4, 30*time.Second)
		stop()
		waitSchedulerIdle(t)
		waitInstanceIdle(t, "demo")

		if got := runs(t, marker); len(got) < 4 || !wholeRounds(got, "high", "low") {
			t.Fatalf("runs = %v, want whole rounds of [high low] with no round mixed into another", got)
		}
	})
}
