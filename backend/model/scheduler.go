package model

import (
	"dacapo/backend/platform"
	"dacapo/backend/utils"
	"errors"
	"fmt"
	"os/exec"
	"sync"
)

// ErrQueueBusy is returned when a queue reset would touch a round in progress.
var ErrQueueBusy = errors.New("the scheduler or the instance is running or updating")

var ErrManualStop = errors.New("task manually stopped")

// Task status constants
const (
	StatusPending  string = "pending"
	StatusRunning  string = "running"
	StatusUpdating string = "updating"
	StatusFailed   string = "failed"
)

// SchedulerResult represents the result of a scheduler run
type SchedulerResult struct {
	Success      bool
	FailedCount  int
	SuccessCount int
	TotalCount   int
	FailedNames  []string
	Results      []InstanceResult
}

// InstanceResult represents the result of a single instance execution
type InstanceResult struct {
	Name     string
	TaskName string // Name of the task that failed (if applicable)
	Success  bool
	Error    string
}

// TaskQueue represents the task queue status for an instance
type TaskQueue struct {
	Running string   `json:"running"`
	Waiting []string `json:"waiting"`
	Stopped []string `json:"stopped"`
}

// TaskManager handles task execution for a specific instance
type TaskManager struct {
	InstanceName string
	Status       string
	Queue        TaskQueue
	Cmd          *exec.Cmd // Current executing command
	ManualStop   bool
	LastError    string // Last error message
	// RoundDone is set when a round ran to its end, so the queue holds the
	// finished round. The next round that starts the instance prepares a fresh
	// queue first. It is cleared when the user edits the queue, so an
	// arrangement made after a round runs as it is. It lives in memory only.
	RoundDone bool
	queueMu   sync.Mutex // Protects every queue read and write.
	cmdMu     sync.Mutex // Protects command start, cancellation and cleanup.
	process   *platform.TaskProcess
}

// SwitchRun switches to the next task in the queue and returns its name
func (tm *TaskManager) SwitchRun() string {
	tm.queueMu.Lock()
	defer tm.queueMu.Unlock()
	tm.removeRun()

	if len(tm.Queue.Waiting) == 0 {
		return ""
	}
	nextTask := tm.Queue.Waiting[0]
	tm.Queue.Waiting = tm.Queue.Waiting[1:]
	tm.Queue.Running = nextTask

	return nextTask
}

// RemoveRun moves the currently running task to the stopped list
func (tm *TaskManager) RemoveRun() {
	tm.queueMu.Lock()
	defer tm.queueMu.Unlock()
	tm.removeRun()
}

// removeRun is called with queueMu held.
func (tm *TaskManager) removeRun() {
	if tm.Queue.Running != "" {
		tm.Queue.Stopped = append(tm.Queue.Stopped, tm.Queue.Running)
		tm.Queue.Running = ""
	}
}

// GetTaskQueue returns an independent snapshot while holding the queue lock.
func (tm *TaskManager) GetTaskQueue() TaskQueue {
	tm.queueMu.Lock()
	defer tm.queueMu.Unlock()
	return TaskQueue{Running: tm.Queue.Running, Waiting: append([]string{}, tm.Queue.Waiting...), Stopped: append([]string{}, tm.Queue.Stopped...)}
}

// Cancel terminates the current task execution
func (tm *TaskManager) Cancel() {
	tm.cmdMu.Lock()
	defer tm.cmdMu.Unlock()

	tm.ManualStop = true
	if tm.process != nil {
		if err := tm.process.Close(true); err != nil {
			utils.Logger.Errorf("[%s]: Failed to terminate task process tree: %v", tm.InstanceName, err)
		} else {
			tm.process = nil
		}
	}
}

// StartCommand starts and publishes the process in the same step as cancellation.
func (tm *TaskManager) StartCommand(cmd *exec.Cmd) error {
	tm.cmdMu.Lock()

	if tm.ManualStop {
		tm.ManualStop = false
		tm.cmdMu.Unlock()
		return ErrManualStop
	}
	process, err := platform.StartTaskCommand(cmd)
	if err != nil {
		tm.cmdMu.Unlock()
		// Wait outside cmdMu so a context cancellation can finish its callback.
		if cmd.Process != nil {
			cmd.Wait()
		}
		return err
	}
	tm.Cmd = cmd
	tm.process = process
	tm.cmdMu.Unlock()
	return nil
}

// CommandFinished clears the process and consumes its manual-stop flag.
func (tm *TaskManager) CommandFinished() bool {
	tm.cmdMu.Lock()
	defer tm.cmdMu.Unlock()

	manualStop := tm.ManualStop
	if tm.process != nil {
		if err := tm.process.Close(false); err != nil {
			utils.Logger.Errorf("[%s]: Failed to release task process tree: %v", tm.InstanceName, err)
		}
		tm.process = nil
	}
	tm.Cmd = nil
	tm.ManualStop = false
	return manualStop
}

// Reservation holds the instances of a scheduled round that has not begun
// yet. While it is pending, no other start or reset takes these instances, so
// nothing can run between the trigger of the round and its start.
type Reservation struct {
	names map[string]bool
}

// Round identifies one global run and wakes its workers when it ends.
type Round struct {
	done chan struct{}
}

func (r *Round) Done() <-chan struct{} { return r.done }

// Scheduler manages task execution across multiple instances
type Scheduler struct {
	TaskManagers map[string]*TaskManager
	IsRunning    bool
	CronExpr     string
	AutoClose    bool
	CloseFunc    func()
	mu           sync.Mutex // Protects scheduler state and instance lifecycle.
	pending      *Reservation
	round        *Round
}

var scheduler *Scheduler

// GetScheduler initializes or returns the existing scheduler
func GetScheduler() *Scheduler {
	if scheduler == nil {
		scheduler = &Scheduler{
			TaskManagers: make(map[string]*TaskManager),
		}
	}

	// Synchronize with database state
	scheduler.SyncWithDatabase()
	return scheduler
}

func (s *Scheduler) TriggerCloseFunc() {
	if s.CanAutoClose() && s.CloseFunc != nil {
		s.CloseFunc()
	}
}

func (s *Scheduler) SetAutoClose(autoClose bool) {
	s.mu.Lock()
	s.AutoClose = autoClose
	s.mu.Unlock()
}

func (s *Scheduler) CanAutoClose() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.AutoClose
}

// Stop halts the scheduler
func (s *Scheduler) Stop() {
	s.mu.Lock()
	s.stop()
	s.mu.Unlock()
}

// stop is called with s.mu held.
func (s *Scheduler) stop() {
	s.IsRunning = false
	s.pending = nil
	if s.round != nil {
		close(s.round.done)
		s.round = nil
	}
}

// FinishRound changes global state only for the round that is still current.
func (s *Scheduler) FinishRound(r *Round) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.round != r {
		return false
	}
	s.stop()
	return true
}

func (s *Scheduler) RoundRunning(r *Round) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.IsRunning && s.round == r
}

// Start activates the scheduler
func (s *Scheduler) Start() {
	s.mu.Lock()
	s.IsRunning = true
	s.mu.Unlock()
}

// Running reports whether a round of all instances is in progress. It reads
// IsRunning under the lock, unlike the field itself.
func (s *Scheduler) Running() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.IsRunning
}

// StartRound marks the scheduler as running for a round of all instances. A
// manual round (r is nil) is refused while a scheduled round is reserved and
// has not begun yet, so it cannot take over the instances of that round.
func (s *Scheduler) StartRound(r *Reservation) (*Round, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.IsRunning {
		return nil, fmt.Errorf("%w: scheduler is already running", ErrQueueBusy)
	}
	if r == nil && s.pending != nil {
		return nil, fmt.Errorf("%w: a scheduled round is about to start", ErrQueueBusy)
	}
	if r != nil && s.pending != r {
		return nil, fmt.Errorf("%w: the reservation of the scheduled round has ended", ErrQueueBusy)
	}
	s.IsRunning = true
	s.round = &Round{done: make(chan struct{})}
	return s.round, nil
}

// SyncWithDatabase synchronizes scheduler state with the database
func (s *Scheduler) SyncWithDatabase() {
	s.mu.Lock()
	defer s.mu.Unlock()

	// Get all instances from database
	instanceNames, err := GetAllIstNames()
	if err != nil {
		utils.Logger.Error("Failed to get instances from database: ", err)
		return
	}

	// Track instances that exist in the database
	existingInstances := make(map[string]bool)
	for _, istName := range instanceNames {
		existingInstances[istName] = true

		// Create TaskManager for new instances
		if _, exists := s.TaskManagers[istName]; !exists {
			var istInfo InstanceInfo
			if err := istInfo.GetByName(istName); err != nil {
				utils.Logger.Errorf("[%s]: Failed to get instance info: %v", istName, err)
				continue
			}

			waitingQueue, stoppedQueue := istInfo.GetTaskQueue()
			s.TaskManagers[istName] = &TaskManager{
				InstanceName: istName,
				Status:       StatusPending,
				Queue: TaskQueue{
					Running: "",
					Waiting: waitingQueue,
					Stopped: stoppedQueue,
				},
			}
		}
	}

	// Remove instances that no longer exist in the database
	for istName := range s.TaskManagers {
		if !existingInstances[istName] {
			utils.Logger.Infof("[%s]: Removing deleted instance from scheduler", istName)
			delete(s.TaskManagers, istName)
		}
	}
}

// GetTaskManager returns the task manager for a specific instance
func (s *Scheduler) GetTaskManager(istName string) *TaskManager {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.TaskManagers[istName]
}

// GetTaskQueue returns a copy of the queue of an instance, and whether the
// instance is known. The copy is taken under the lock, so it is safe to read
// while a round or a reset job is changing the queue.
func (s *Scheduler) GetTaskQueue(istName string) (TaskQueue, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	tm, ok := s.TaskManagers[istName]
	if !ok {
		return TaskQueue{}, false
	}
	return tm.GetTaskQueue(), true
}

// GetTaskStates returns an instance-state snapshot for WebSocket connections.
func (s *Scheduler) GetTaskStates() map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()
	states := make(map[string]string, len(s.TaskManagers))
	for name, tm := range s.TaskManagers {
		states[name] = tm.Status
	}
	return states
}

// GetTaskQueues returns a snapshot of all task queues
func (s *Scheduler) GetTaskQueues() map[string]TaskQueue {
	s.mu.Lock()
	defer s.mu.Unlock()

	result := make(map[string]TaskQueue, len(s.TaskManagers))
	for name, tm := range s.TaskManagers {
		result[name] = tm.GetTaskQueue()
	}
	return result
}

// ResetQueues rebuilds the waiting and stopped queues of the given instances
// from the active flag and priority of their tasks in the database, the same
// way they are built at startup. Disabled tasks stay in the stopped queue and
// a failed status is cleared so the instance can run again. Nothing changes
// while the scheduler or any of the instances is running or updating, or while
// a scheduled round is reserved: a round in progress is never reordered and no
// task is stopped.
func (s *Scheduler) ResetQueues(names []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.pending != nil {
		return fmt.Errorf("%w: a scheduled round is about to start", ErrQueueBusy)
	}
	return s.resetQueues(names)
}

// reserved reports whether a scheduled round that has not begun holds the
// instance. The caller holds s.mu.
func (s *Scheduler) reserved(name string) bool {
	return s.pending != nil && s.pending.names[name]
}

// Reserve holds the instances for the scheduled round that follows, which
// begins with BeginRound passing the returned reservation. A reset that fires
// in between skips these instances. It is refused while the scheduler or any
// of the instances is running or updating, or while another reservation is
// pending. The reservation ends when its last instance begins its round, when
// it is released with ReleaseReservation, or when the scheduler stops.
func (s *Scheduler) Reserve(names []string) (*Reservation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.pending != nil {
		return nil, fmt.Errorf("%w: another scheduled round is about to start", ErrQueueBusy)
	}
	if s.IsRunning {
		return nil, ErrQueueBusy
	}
	// Check every instance before reserving any.
	for _, name := range names {
		tm, ok := s.TaskManagers[name]
		if !ok {
			return nil, fmt.Errorf("instance not found: %s", name)
		}
		if tm.Status == StatusRunning || tm.Status == StatusUpdating {
			return nil, fmt.Errorf("%w: %s", ErrQueueBusy, name)
		}
	}

	r := &Reservation{names: make(map[string]bool, len(names))}
	for _, name := range names {
		r.names[name] = true
	}
	s.pending = r
	return r, nil
}

// BeginRound marks the start of a round of istName. r is the reservation of a
// scheduled round or nil for a manual start, which is refused while istName is
// reserved for a scheduled round. A round is also refused while the instance
// is running or updating.
//
// A scheduled round is always a new round: its queue is rebuilt from the
// database, so a finished, interrupted or failed round never blocks the next
// scheduled one. A manual round is rebuilt as well when the previous round ran
// to its end and the user has not edited the queue since; otherwise the queue
// runs as it is, so a manual start continues an interrupted round or runs the
// arrangement the user made. The queue is rebuilt in the same step that marks
// the instance as running, so nothing can change it in between.
func (s *Scheduler) BeginRound(istName string, r *Reservation, round *Round) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if round != nil && s.round != round {
		return fmt.Errorf("%w: scheduler round has ended", ErrQueueBusy)
	}
	if r == nil && s.reserved(istName) {
		return fmt.Errorf("%w: %s is reserved for a scheduled round", ErrQueueBusy, istName)
	}
	if r != nil && s.pending != r {
		return fmt.Errorf("%w: the reservation of the scheduled round has ended", ErrQueueBusy)
	}
	tm, ok := s.TaskManagers[istName]
	if !ok {
		return fmt.Errorf("instance not found: %s", istName)
	}
	if tm.Status == StatusRunning || tm.Status == StatusUpdating {
		return fmt.Errorf("%w: %s", ErrQueueBusy, istName)
	}

	if r != nil || tm.RoundDone {
		if err := s.rebuildQueue(tm); err != nil {
			return fmt.Errorf("failed to prepare the queue of %s: %w", istName, err)
		}
	}

	tm.cmdMu.Lock()
	tm.ManualStop = false
	tm.cmdMu.Unlock()
	tm.LastError = ""
	tm.Status = StatusRunning
	if r != nil {
		delete(r.names, istName)
		if len(r.names) == 0 {
			s.pending = nil
		}
	}
	return nil
}

// ReleaseReservation drops a reservation whose round will not begin.
func (s *Scheduler) ReleaseReservation(r *Reservation) {
	if r == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.pending == r {
		s.pending = nil
	}
}

// resetQueues rebuilds the queues of names. The caller holds s.mu.
func (s *Scheduler) resetQueues(names []string) error {
	if s.IsRunning {
		return ErrQueueBusy
	}
	// Check every instance before changing any queue, so a reset is all or nothing.
	managers := make([]*TaskManager, 0, len(names))
	for _, name := range names {
		tm, ok := s.TaskManagers[name]
		if !ok {
			return fmt.Errorf("instance not found: %s", name)
		}
		if tm.Status == StatusRunning || tm.Status == StatusUpdating {
			return fmt.Errorf("%w: %s", ErrQueueBusy, name)
		}
		managers = append(managers, tm)
	}

	// Load every queue before changing any, so a failed load leaves all queues as they are.
	queues := make([]TaskQueue, 0, len(managers))
	for _, tm := range managers {
		queue, err := loadQueue(tm.InstanceName)
		if err != nil {
			return err
		}
		queues = append(queues, queue)
	}
	for i, tm := range managers {
		tm.queueMu.Lock()
		tm.Queue = queues[i]
		tm.queueMu.Unlock()
		tm.LastError = ""
		tm.Status = StatusPending
		tm.RoundDone = false
	}
	return nil
}

// rebuildQueue replaces the queue of tm with the queue built from the tasks of
// its instance in the database, the same way it is built at startup. The
// caller holds s.mu and has checked that the instance is idle.
func (s *Scheduler) rebuildQueue(tm *TaskManager) error {
	queue, err := loadQueue(tm.InstanceName)
	if err != nil {
		return err
	}
	tm.queueMu.Lock()
	tm.Queue = queue
	tm.queueMu.Unlock()
	tm.RoundDone = false
	return nil
}

// loadQueue builds the waiting and stopped queues of an instance from the
// active flag and priority of its tasks.
func loadQueue(istName string) (TaskQueue, error) {
	var istInfo InstanceInfo
	if err := istInfo.GetByName(istName); err != nil {
		return TaskQueue{}, fmt.Errorf("failed to load tasks of %s: %w", istName, err)
	}
	waiting, stopped := istInfo.GetTaskQueue()
	return TaskQueue{Waiting: waiting, Stopped: stopped}, nil
}

// UpdateQueue updates task queues
func (s *Scheduler) UpdateQueue(queues map[string]TaskQueue) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// utils.Logger.Debugf("Updating queues: %+v", queues)
	for istName, queue := range queues {
		if tm, ok := s.TaskManagers[istName]; ok {
			tm.queueMu.Lock()
			tm.Queue = TaskQueue{
				Running: queue.Running,
				Waiting: append([]string{}, queue.Waiting...),
				Stopped: append([]string{}, queue.Stopped...),
			}
			tm.queueMu.Unlock()
			// The queue is the user's arrangement from now on.
			tm.RoundDone = false
		}
	}
}

// RoundFinished records that the round of istName ran to its end. The queue
// with its finished tasks stays as it is until the next round starts.
func (s *Scheduler) RoundFinished(istName string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if tm, ok := s.TaskManagers[istName]; ok {
		tm.RoundDone = true
	}
}

// UpdateTaskManagerStatus updates the status of a task manager
func (s *Scheduler) UpdateTaskManagerStatus(istName, status string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if tm, ok := s.TaskManagers[istName]; ok {
		tm.Status = status
		utils.Logger.Infof("[%s]: status: %s", istName, status)
	}
}

// TaskRunning reads instance execution status under the scheduler lock.
func (s *Scheduler) TaskRunning(istName string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	tm := s.TaskManagers[istName]
	return tm != nil && tm.Status == StatusRunning
}

// CancelTask cancels task execution for an instance
func (s *Scheduler) CancelTask(istName string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if tm, ok := s.TaskManagers[istName]; ok {
		tm.Cancel()
	}
}

// DeleteInstance shares the instance-start lock through validation and deletion.
func (s *Scheduler) DeleteInstance(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if tm := s.TaskManagers[name]; tm != nil && (tm.Status == StatusRunning || tm.Status == StatusUpdating) {
		return fmt.Errorf("cannot delete instance %s while it is %s: %w", name, tm.Status, ErrQueueBusy)
	}
	if err := DeleteIstInfoByName(name); err != nil {
		return err
	}
	if err := DeleteIstConfByName(name); err != nil {
		return err
	}
	delete(s.TaskManagers, name)
	return nil
}

// BeginUpdate validates and marks an update under the instance-start lock.
func (s *Scheduler) BeginUpdate(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tm := s.TaskManagers[name]
	if tm == nil {
		return fmt.Errorf("instance not found: %s", name)
	}
	if tm.Status == StatusRunning || tm.Status == StatusUpdating || s.reserved(name) {
		return fmt.Errorf("cannot update - instance is busy: %w", ErrQueueBusy)
	}
	tm.Status = StatusUpdating
	return nil
}

func (s *Scheduler) TaskState(name string) (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if tm := s.TaskManagers[name]; tm != nil {
		return tm.Status, tm.LastError
	}
	return "", ""
}

// StopTask changes cancellation, status and queue as one instance operation.
func (s *Scheduler) StopTask(name string, err error) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	tm := s.TaskManagers[name]
	if tm == nil {
		return false
	}
	if err == nil {
		tm.Cancel()
		tm.LastError = ""
		tm.Status = StatusPending
	} else {
		tm.LastError = err.Error()
		tm.Status = StatusFailed
	}
	tm.RemoveRun()
	return true
}
