package model

import (
	"errors"
	"slices"
	"testing"

	"dacapo/backend/utils"

	orderedmap "github.com/wk8/go-ordered-map/v2"
	"go.uber.org/zap"
)

// setupSchedulerTest points the database and the log directory at a temporary
// directory and starts from an empty scheduler.
func setupSchedulerTest(t *testing.T) {
	t.Chdir(t.TempDir())
	utils.Logger = zap.NewNop().Sugar()
	scheduler = nil
	InitDB()
}

type seedTask struct {
	name     string
	active   bool
	priority uint
}

// seedInstance saves an instance with the given tasks through the regular
// creation path, so the database holds the same shape as a real instance.
func seedInstance(t *testing.T, name string, tasks ...seedTask) {
	t.Helper()
	menu := orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, ItemConf]]]()
	for _, task := range tasks {
		base := orderedmap.New[string, *orderedmap.OrderedMap[string, ItemConf]]()
		items := orderedmap.New[string, ItemConf]()
		items.Set("active", ItemConf{Value: task.active})
		items.Set("priority", ItemConf{Value: task.priority})
		items.Set("command", ItemConf{Value: "echo " + task.name})
		base.Set("_Base", items)
		menu.Set(task.name, base)
	}
	tpl := &TemplateConf{OM: orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, ItemConf]]]]()}
	tpl.OM.Set("Jobs", menu)

	var ist InstanceInfo
	if err := ist.Create(name, "tpl", tpl); err != nil {
		t.Fatalf("create instance %s: %v", name, err)
	}
	if err := ist.UpdateField("ready", true); err != nil {
		t.Fatalf("mark instance %s ready: %v", name, err)
	}
}

func queueOf(t *testing.T, name string) TaskQueue {
	t.Helper()
	tm := GetScheduler().GetTaskManager(name)
	if tm == nil {
		t.Fatalf("no task manager for %s", name)
	}
	return tm.Queue
}

func checkQueue(t *testing.T, name string, waiting, stopped []string) {
	t.Helper()
	got := queueOf(t, name)
	if !slices.Equal(got.Waiting, waiting) || !slices.Equal(got.Stopped, stopped) {
		t.Fatalf("%s queue = waiting %v stopped %v, want waiting %v stopped %v", name, got.Waiting, got.Stopped, waiting, stopped)
	}
}

func TestSchedulerResetQueues(t *testing.T) {
	t.Run("rebuilds waiting by priority and keeps disabled tasks stopped", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"low", true, 30}, seedTask{"off", false, 22}, seedTask{"high", true, 26})
		checkQueue(t, "demo", []string{"high", "low"}, []string{"off"})

		// A finished round leaves every task in the stopped queue.
		GetScheduler().UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"high", "low", "off"}}})
		checkQueue(t, "demo", nil, []string{"high", "low", "off"})

		if err := GetScheduler().ResetQueues([]string{"demo"}); err != nil {
			t.Fatalf("reset: %v", err)
		}
		checkQueue(t, "demo", []string{"high", "low"}, []string{"off"})
	})

	t.Run("clears a failed status so the instance can run again", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		s.UpdateTaskManagerStatus("demo", StatusFailed)
		s.GetTaskManager("demo").LastError = "boom"

		if err := s.ResetQueues([]string{"demo"}); err != nil {
			t.Fatalf("reset: %v", err)
		}
		if tm := s.GetTaskManager("demo"); tm.Status != StatusPending || tm.LastError != "" {
			t.Fatalf("status = %q, last error = %q, want pending with no error", tm.Status, tm.LastError)
		}
	})

	t.Run("refuses while the scheduler is running", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		s.UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"a"}}})
		s.Start()
		defer s.Stop()

		if err := s.ResetQueues([]string{"demo"}); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("reset error = %v, want ErrQueueBusy", err)
		}
		checkQueue(t, "demo", nil, []string{"a"})
	})

	t.Run("refuses while an instance is running or updating and changes nothing", func(t *testing.T) {
		for _, status := range []string{StatusRunning, StatusUpdating} {
			setupSchedulerTest(t)
			seedInstance(t, "busy", seedTask{"a", true, 30})
			seedInstance(t, "idle", seedTask{"b", true, 30})
			s := GetScheduler()
			s.UpdateQueue(map[string]TaskQueue{"busy": {Stopped: []string{"a"}}, "idle": {Stopped: []string{"b"}}})
			s.UpdateTaskManagerStatus("busy", status)

			err := s.ResetQueues([]string{"busy", "idle"})
			if !errors.Is(err, ErrQueueBusy) {
				t.Fatalf("%s: reset error = %v, want ErrQueueBusy", status, err)
			}
			// The idle instance in the same request is left alone as well.
			checkQueue(t, "busy", nil, []string{"a"})
			checkQueue(t, "idle", nil, []string{"b"})
		}
	})

	t.Run("unknown instance changes nothing", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		s.UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"a"}}})

		if err := s.ResetQueues([]string{"demo", "ghost"}); err == nil || errors.Is(err, ErrQueueBusy) {
			t.Fatalf("reset error = %v, want an error that names the missing instance", err)
		}
		checkQueue(t, "demo", nil, []string{"a"})
	})

	t.Run("only resets the named instances", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "one", seedTask{"a", true, 30})
		seedInstance(t, "two", seedTask{"b", true, 30})
		s := GetScheduler()
		s.UpdateQueue(map[string]TaskQueue{"one": {Stopped: []string{"a"}}, "two": {Stopped: []string{"b"}}})

		if err := s.ResetQueues([]string{"one"}); err != nil {
			t.Fatalf("reset: %v", err)
		}
		checkQueue(t, "one", []string{"a"}, nil)
		checkQueue(t, "two", nil, []string{"b"})

		if err := s.ResetQueues(nil); err != nil {
			t.Fatalf("reset with no instance: %v", err)
		}
		checkQueue(t, "two", nil, []string{"b"})
	})

	t.Run("repeating the reset does not duplicate tasks", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 29}, seedTask{"b", true, 30}, seedTask{"off", false, 30})
		s := GetScheduler()
		for i := 0; i < 3; i++ {
			if err := s.ResetQueues([]string{"demo"}); err != nil {
				t.Fatalf("reset %d: %v", i, err)
			}
		}
		checkQueue(t, "demo", []string{"a", "b"}, []string{"off"})
	})
}

func TestSchedulerReservation(t *testing.T) {
	t.Run("keeps the instances for the scheduled round until it begins", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		seedInstance(t, "other", seedTask{"b", true, 30})
		s := GetScheduler()
		s.UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"a"}}, "other": {Stopped: []string{"b"}}})

		reservation, err := s.Reserve([]string{"demo"})
		if err != nil {
			t.Fatalf("reserve: %v", err)
		}
		// Reserving keeps the queue as it is; only a reset rebuilds it.
		checkQueue(t, "demo", nil, []string{"a"})

		// Nothing else may reset or reserve while the scheduled round is pending.
		if err := s.ResetQueues([]string{"demo"}); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("reset error = %v, want ErrQueueBusy", err)
		}
		if err := s.ResetQueues([]string{"other"}); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("reset of another instance error = %v, want ErrQueueBusy", err)
		}
		checkQueue(t, "demo", nil, []string{"a"})
		checkQueue(t, "other", nil, []string{"b"})
		if _, err := s.Reserve([]string{"other"}); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("second reservation error = %v, want ErrQueueBusy", err)
		}

		// A manual start cannot take the reserved instance, other instances stay free.
		if err := s.BeginRound("demo", nil, nil); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("manual start error = %v, want ErrQueueBusy", err)
		}
		if err := s.BeginRound("other", nil, nil); err != nil {
			t.Fatalf("manual start of another instance: %v", err)
		}
		s.UpdateTaskManagerStatus("other", StatusPending)

		// The scheduled round begins with its reservation, which ends with it.
		if err := s.BeginRound("demo", reservation, nil); err != nil {
			t.Fatalf("scheduled start: %v", err)
		}
		if status := s.GetTaskManager("demo").Status; status != StatusRunning {
			t.Fatalf("status = %q, want running", status)
		}
		if err := s.ResetQueues([]string{"other"}); err != nil {
			t.Fatalf("reset after the round began: %v", err)
		}
	})

	t.Run("releases a reservation whose round does not begin", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		reservation, err := s.Reserve([]string{"demo"})
		if err != nil {
			t.Fatalf("reserve: %v", err)
		}

		s.ReleaseReservation(reservation)
		// The released reservation no longer starts a round, a manual start can.
		if err := s.BeginRound("demo", reservation, nil); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("start with a released reservation error = %v, want ErrQueueBusy", err)
		}
		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("manual start after the release: %v", err)
		}
	})

	t.Run("a reservation ends when the scheduler stops", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		reservation, err := s.Reserve([]string{"demo"})
		if err != nil {
			t.Fatalf("reserve: %v", err)
		}

		s.Start()
		s.Stop()
		if err := s.BeginRound("demo", reservation, nil); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("start after a stop error = %v, want ErrQueueBusy", err)
		}
		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("manual start after a stop: %v", err)
		}
	})

	t.Run("a manual round of all instances waits for a reserved round", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		reservation, err := s.Reserve([]string{"demo"})
		if err != nil {
			t.Fatalf("reserve: %v", err)
		}

		if _, err := s.StartRound(nil); !errors.Is(err, ErrQueueBusy) {
			t.Fatalf("manual round error = %v, want ErrQueueBusy", err)
		}
		if s.IsRunning {
			t.Fatal("a refused manual round marked the scheduler as running")
		}
		if _, err := s.StartRound(reservation); err != nil {
			t.Fatalf("scheduled round: %v", err)
		}
		if !s.IsRunning {
			t.Fatal("the scheduled round did not mark the scheduler as running")
		}
	})
}

func TestSchedulerBeginRound(t *testing.T) {
	t.Run("the first round runs the queue built at startup", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"low", true, 30}, seedTask{"off", false, 22}, seedTask{"high", true, 26})
		s := GetScheduler()

		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("begin round: %v", err)
		}
		checkQueue(t, "demo", []string{"high", "low"}, []string{"off"})
	})

	t.Run("a round after a finished one prepares the queue by priority", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"low", true, 30}, seedTask{"off", false, 22}, seedTask{"high", true, 26})
		s := GetScheduler()
		// The finished round left every task in the stopped queue.
		s.UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"off", "high", "low"}}})
		s.RoundFinished("demo")

		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("begin round: %v", err)
		}
		checkQueue(t, "demo", []string{"high", "low"}, []string{"off"})
	})

	t.Run("the queue the user arranged after a round runs as it is", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 29}, seedTask{"b", true, 30})
		s := GetScheduler()
		s.RoundFinished("demo")
		// The user puts one finished task back and leaves the other stopped.
		s.UpdateQueue(map[string]TaskQueue{"demo": {Waiting: []string{"b"}, Stopped: []string{"a"}}})

		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("begin round: %v", err)
		}
		checkQueue(t, "demo", []string{"b"}, []string{"a"})
	})

	t.Run("a queue the user emptied stays empty", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		s.RoundFinished("demo")
		s.UpdateQueue(map[string]TaskQueue{"demo": {Stopped: []string{"a"}}})

		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("begin round: %v", err)
		}
		checkQueue(t, "demo", nil, []string{"a"})
	})

	t.Run("an interrupted round is continued, not prepared", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"slow", true, 29}, seedTask{"next", true, 30})
		s := GetScheduler()
		// The user stopped the round during its first task.
		s.UpdateQueue(map[string]TaskQueue{"demo": {Waiting: []string{"next"}, Stopped: []string{"slow"}}})

		if err := s.BeginRound("demo", nil, nil); err != nil {
			t.Fatalf("begin round: %v", err)
		}
		checkQueue(t, "demo", []string{"next"}, []string{"slow"})
	})

	t.Run("a scheduled round is always prepared", func(t *testing.T) {
		for name, finished := range map[string]bool{"after an interruption": false, "after the user arranged the queue": true} {
			t.Run(name, func(t *testing.T) {
				setupSchedulerTest(t)
				seedInstance(t, "demo", seedTask{"slow", true, 29}, seedTask{"next", true, 30})
				s := GetScheduler()
				if finished {
					s.RoundFinished("demo")
				}
				s.UpdateQueue(map[string]TaskQueue{"demo": {Waiting: []string{"next"}, Stopped: []string{"slow"}}})
				reservation, err := s.Reserve([]string{"demo"})
				if err != nil {
					t.Fatalf("reserve: %v", err)
				}

				if err := s.BeginRound("demo", reservation, nil); err != nil {
					t.Fatalf("begin scheduled round: %v", err)
				}
				checkQueue(t, "demo", []string{"slow", "next"}, nil)
			})
		}
	})

	t.Run("a round does not start when the queue cannot be loaded", func(t *testing.T) {
		setupSchedulerTest(t)
		seedInstance(t, "demo", seedTask{"a", true, 30})
		s := GetScheduler()
		s.RoundFinished("demo")
		if err := DeleteIstInfoByName("demo"); err != nil {
			t.Fatalf("delete instance: %v", err)
		}

		if err := s.BeginRound("demo", nil, nil); err == nil {
			t.Fatal("the round started although the queue could not be prepared")
		}
		tm := s.GetTaskManager("demo")
		if tm.Status != StatusPending || !tm.RoundDone {
			t.Fatalf("status = %q, round done = %v, want the instance left as it was", tm.Status, tm.RoundDone)
		}
		// Reading through GetScheduler would drop the deleted instance, so read the manager directly.
		if !slices.Equal(tm.Queue.Waiting, []string{"a"}) || len(tm.Queue.Stopped) != 0 {
			t.Fatalf("queue = waiting %v stopped %v, want the queue left as it was", tm.Queue.Waiting, tm.Queue.Stopped)
		}
	})
}
