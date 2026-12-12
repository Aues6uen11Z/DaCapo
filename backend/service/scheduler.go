package service

import (
	"bufio"
	"bytes"
	"context"
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/autobrr/go-shellwords"
	"github.com/robfig/cron/v3"
	"golang.org/x/text/encoding/simplifiedchinese"
)

var ErrManualStop = model.ErrManualStop

// Constants for scheduler configuration
const (
	MaxErrorLength      = 2000             // Maximum length of error message in notification
	UpdateCheckInterval = 10 * time.Second // Interval to check for instance updates
)

type SchedulerService struct {
	wsService            *WebSocketService
	notifService         *NotificationService
	runningChangeMu      sync.RWMutex
	runningChangeHandler func(bool)
	shortcutActionMu     sync.Mutex
	cronMu               sync.Mutex
	cron                 *cron.Cron
	cronEntries          []cron.EntryID
	roundMu              sync.Mutex // Serializes global start, stop and completion.
	roundDone            chan struct{}
}

// Toggle uses the same manual-run behaviour as the scheduler controls.
func (s *SchedulerService) Toggle() {
	s.shortcutActionMu.Lock()
	defer s.shortcutActionMu.Unlock()
	scheduler := model.GetScheduler()
	if scheduler.Running() {
		scheduler.SetAutoClose(false)
		s.StopAll()
	} else {
		s.startAll(nil, true)
	}
}

// StopForeground stops one running foreground instance; the round continues.
func (s *SchedulerService) StopForeground() error {
	s.shortcutActionMu.Lock()
	defer s.shortcutActionMu.Unlock()
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		return err
	}
	for _, instance := range instances {
		if instance.Background {
			continue
		}
		if model.GetScheduler().TaskRunning(instance.Name) {
			s.stopOne(instance.Name, nil)
			return nil
		}
	}
	return nil
}

// SetRunningChangeHandler registers a callback for global scheduler state changes.
func (s *SchedulerService) SetRunningChangeHandler(handler func(bool)) {
	s.runningChangeMu.Lock()
	s.runningChangeHandler = handler
	s.runningChangeMu.Unlock()
}

func (s *SchedulerService) setRunning(running bool) {
	scheduler := model.GetScheduler()
	if running {
		scheduler.Start()
	} else {
		scheduler.Stop()
	}
	s.runningChanged(running)
}

// runningChanged informs the handler of the scheduler state.
func (s *SchedulerService) runningChanged(running bool) {
	s.runningChangeMu.RLock()
	handler := s.runningChangeHandler
	s.runningChangeMu.RUnlock()
	if handler != nil {
		handler(running)
	}
}

// UpdateTaskQueue updates the task queue
func (s *SchedulerService) UpdateTaskQueue(queues map[string]model.TaskQueue) {
	scheduler := model.GetScheduler()
	scheduler.UpdateQueue(queues)
}

// ResetQueues rebuilds the task queues of the given instances from the
// database and pushes the result to the clients. It fails with
// model.ErrQueueBusy, changing nothing, while a round may be in progress or a
// scheduled round is reserved.
func (s *SchedulerService) ResetQueues(names []string) error {
	if err := model.GetScheduler().ResetQueues(names); err != nil {
		return err
	}
	s.broadcastReset(names)
	return nil
}

// Reserve holds the instances for the scheduled round that follows, so that
// nothing else starts or resets them in between, see model.Scheduler.Reserve.
func (s *SchedulerService) Reserve(names []string) (*model.Reservation, error) {
	return model.GetScheduler().Reserve(names)
}

// ScheduledRun is one cron-driven entry that starts a round. Each cron job
// owns its own ScheduledRun.
type ScheduledRun struct {
	mu sync.Mutex // held from the reservation until start has been called
}

// Start reserves names for the round and calls start with that reservation.
// When the reservation fails, because the scheduler or an instance is still
// running or updating, nothing is started: the queues, the tasks that are
// running and the scheduler flags are left as they are, and the next time the
// cron fires tries again. It returns whether start was called. A trigger that
// arrives while the previous one is still starting is skipped for the same
// reason, so one cron job never starts two rounds at once. The queue of the
// round is prepared when the round begins, see model.Scheduler.BeginRound.
func (r *ScheduledRun) Start(s *SchedulerService, names []string, start func(*model.Reservation)) bool {
	if !r.mu.TryLock() {
		utils.Logger.Warnf("Scheduled run skipped: the previous one is still starting")
		return false
	}
	defer r.mu.Unlock()

	reservation, err := s.Reserve(names)
	if err != nil {
		utils.Logger.Warnf("Scheduled run skipped, the current queues are kept: %v", err)
		return false
	}
	start(reservation)
	return true
}

// broadcastReset pushes the rebuilt queues to the clients.
func (s *SchedulerService) broadcastReset(names []string) {
	for _, name := range names {
		s.wsService.BroadcastState(name, model.StatusPending)
		s.wsService.BroadcastQueue(name)
	}
}

// AddSchedulerCrons registers the cron jobs that start scheduled rounds on c.
// A round that cannot start is skipped until its job fires again.
func (s *SchedulerService) AddSchedulerCrons(c *cron.Cron, instances []model.InstanceInfo, cronExpr string) {
	s.cronMu.Lock()
	defer s.cronMu.Unlock()
	s.addSchedulerCrons(c, instances, cronExpr)
}

func (s *SchedulerService) addSchedulerCrons(c *cron.Cron, instances []model.InstanceInfo, cronExpr string) {
	for _, id := range s.cronEntries {
		s.cron.Remove(id)
	}
	s.cron = c
	s.cronEntries = nil
	model.GetScheduler().CronExpr = cronExpr
	for _, instance := range instances {
		if !instance.Ready || instance.CronExpr == "" {
			continue
		}
		// Each cron job owns its entry, so it never starts a second round
		// while the previous one is still being started.
		run := &ScheduledRun{}
		entryID, err := c.AddFunc(instance.CronExpr, func() {
			// Only this instance is reserved before its own scheduled run.
			run.Start(s, []string{instance.Name}, func(reservation *model.Reservation) {
				s.StartOneReserved(reservation, instance.Name)
			})
		})
		if err != nil {
			utils.Logger.Errorf("[%s]: Failed to add cron job: %v", instance.Name, err)
			continue
		}
		s.cronEntries = append(s.cronEntries, entryID)
		entry := c.Entry(entryID)
		nextRun := entry.Schedule.Next(time.Now()).Format("2006-01-02 15:04:05")
		utils.Logger.Infof("[%s]: Cron job added: %s, next run at %s", instance.Name, instance.CronExpr, nextRun)
	}

	if cronExpr != "" {
		scheduler := model.GetScheduler()
		run := &ScheduledRun{}
		entryID, err := c.AddFunc(cronExpr, func() {
			names, err := readyInstanceNames()
			if err != nil {
				utils.Logger.Warnf("Scheduled run skipped: %v", err)
				return
			}
			run.Start(s, names, func(reservation *model.Reservation) {
				// Set only for a round that really starts, so a skipped round
				// never allows the auto close that follows a scheduled run.
				scheduler.SetAutoClose(true)
				s.StartAllReserved(reservation)
			})
		})
		if err != nil {
			utils.Logger.Errorf("Scheduler failed to add cron job: %v", err)
		} else {
			s.cronEntries = append(s.cronEntries, entryID)
			entry := c.Entry(entryID)
			nextRun := entry.Schedule.Next(time.Now()).Format("2006-01-02 15:04:05")
			utils.Logger.Infof("Scheduler cron job added: %s, next run at %s", cronExpr, nextRun)
		}
	}
}

// ReloadSchedulerCrons replaces run jobs on the active timer, leaving auto actions intact.
func (s *SchedulerService) ReloadSchedulerCrons() error {
	s.cronMu.Lock()
	defer s.cronMu.Unlock()
	if s.cron == nil {
		return nil
	}
	settings, err := model.LoadSettings()
	if err != nil {
		return err
	}
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		return err
	}
	s.addSchedulerCrons(s.cron, instances, settings.SchedulerCron)
	return nil
}

// readyInstanceNames lists the instances a scheduled round covers right now.
// It is read when the cron fires, not when the job is registered, so instances
// created while the app is open are started by the round as well.
func readyInstanceNames() ([]string, error) {
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		return nil, fmt.Errorf("failed to get all instances: %w", err)
	}
	names := make([]string, 0, len(instances))
	for _, instance := range instances {
		if instance.Ready {
			names = append(names, instance.Name)
		}
	}
	return names, nil
}

// UpdateInstanceStatus updates the instance status and broadcasts it
func (s *SchedulerService) UpdateInstanceStatus(instanceName, status string) {
	scheduler := model.GetScheduler()
	scheduler.UpdateTaskManagerStatus(instanceName, status)
	s.wsService.BroadcastState(instanceName, status)
}

// UpdateSchedulerState updates the scheduler state
func (s *SchedulerService) UpdateSchedulerState(actionType, instanceName string) error {
	if actionType == "start" {
		if instanceName == "" {
			// Manual start - disable auto close to prevent unexpected shutdown/hibernate
			return s.startAll(nil, true)
		} else {
			go s.StartOne(instanceName)
		}
	} else if actionType == "stop" {
		if instanceName == "" {
			scheduler := model.GetScheduler()
			scheduler.SetAutoClose(false)
			s.StopAll()
		} else {
			s.stopOne(instanceName, nil)
		}
	}
	return nil
}

// GetTaskQueue broadcasts task queue for an instance
func (s *SchedulerService) GetTaskQueue(instanceName string) {
	s.wsService.BroadcastQueue(instanceName)
}

// SetSchedulerCron sets the scheduler cron expression
func (s *SchedulerService) SetSchedulerCron(cronExpr string) error {
	if err := model.UpdateSettings(&model.ReqUpdateSettings{SchedulerCron: &cronExpr}); err != nil {
		return err
	}
	return s.ReloadSchedulerCrons()
}

// stopOne stops the instance-level task manager
func (s *SchedulerService) stopOne(instanceName string, err error) {
	if !model.GetScheduler().StopTask(instanceName, err) {
		return
	}
	if err == nil {
		utils.Logger.Infof("[%s]: stopped manually", instanceName)
	} else {
		utils.Logger.Errorf("[%s]: task execution failed: %v", instanceName, err)
	}
	status := model.StatusPending
	if err != nil {
		status = model.StatusFailed
	}
	s.wsService.BroadcastState(instanceName, status)
	s.wsService.BroadcastQueue(instanceName)
	if err != nil {
		s.wsService.BroadcastLog(instanceName, err.Error())
	}
}

// RunCommand executes updater commands outside an instance run.
func (s *SchedulerService) RunCommand(tm *model.TaskManager, command string, workDir string) error {
	return s.runCommand(context.Background(), tm, command, workDir)
}

func (s *SchedulerService) runCommand(ctx context.Context, tm *model.TaskManager, command string, workDir string) error {
	// Create command
	args, err := shellwords.Parse(command)
	if len(args) == 0 {
		return fmt.Errorf("empty command after parsing")
	}
	if err != nil {
		return fmt.Errorf("failed to parse command: %w", err)
	}
	cmd := exec.CommandContext(ctx, args[0], args[1:]...)
	cmd.Cancel = func() error {
		tm.Cancel()
		return nil
	}

	// Set environment variables
	cmd.Env = append(os.Environ(),
		"PYTHONUNBUFFERED=1", // Disable Python output buffering
	)

	// Set working directory
	if workDir != "" {
		cmd.Dir = workDir
	}

	// Create pipes for stdout and stderr
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("failed to create stdout pipe: %w", err)
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return fmt.Errorf("failed to create stderr pipe: %w", err)
	}

	// Start command
	if err := tm.StartCommand(cmd); err != nil {
		if errors.Is(err, ErrManualStop) {
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("failed to start command: %w", err)
	}

	// Create wait group to ensure both goroutines complete
	var wg sync.WaitGroup
	var stderrBuf bytes.Buffer

	wg.Add(2)
	go func() {
		defer wg.Done()
		s.processOutput(stdoutPipe, tm.InstanceName, false, nil)
	}()
	go func() {
		defer wg.Done()
		s.processOutput(stderrPipe, tm.InstanceName, true, &stderrBuf)
	}()

	// Drain output before Wait closes the pipes.
	wg.Wait()
	err = cmd.Wait()
	manualStop := tm.CommandFinished()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if manualStop {
		return ErrManualStop
	}

	if err != nil {
		// Build detailed error message with stderr content
		stderrContent := stderrBuf.String()
		if stderrContent != "" {
			// Limit error message length to avoid excessive size
			if len(stderrContent) > MaxErrorLength {
				// Keep the last part which usually contains the actual error
				stderrContent = "...\n" + stderrContent[len(stderrContent)-MaxErrorLength:]
			}
			return fmt.Errorf("command failed with exit code %v:\n%s", err, stderrContent)
		}
		return fmt.Errorf("command failed: %w", err)
	}

	return nil
}

// detectAndConvert detects encoding and converts to UTF-8
func (s *SchedulerService) detectAndConvert(data []byte) string {
	if utf8.Valid(data) {
		return string(data)
	}

	// Try to decode using GBK encoding, which is common for Chinese text
	if decoded, err := simplifiedchinese.GBK.NewDecoder().Bytes(data); err == nil && utf8.Valid(decoded) {
		return string(decoded)
	}

	return string(bytes.ToValidUTF8(data, []byte("�")))
}

// processOutput handles reading from a pipe and broadcasting/logging the output
// If buf is provided, it will also capture the output
func (s *SchedulerService) processOutput(pipe io.ReadCloser, instanceName string, isError bool, buf *bytes.Buffer) {
	defer pipe.Close()

	reader := bufio.NewReader(pipe)
	for {
		line, err := reader.ReadBytes('\n')
		if err != nil && (err != io.EOF || len(line) == 0) {
			if err != io.EOF {
				utils.Logger.Errorf("[%s]: Error reading output: %v", instanceName, err)
			}
			break
		}

		// Remove line breaks and handle empty lines
		line = bytes.TrimRight(line, "\r\n")
		if len(line) == 0 {
			s.wsService.BroadcastLog(instanceName, "")
			if buf != nil {
				buf.WriteString("\n")
			}
			continue
		}

		// Detect encoding and convert
		text := s.detectAndConvert(line)
		s.wsService.BroadcastLog(instanceName, text)

		// Capture to buffer if provided
		if buf != nil {
			buf.WriteString(text)
			buf.WriteString("\n")
		}

		if isError {
			utils.Logger.Errorf("[%s]: %s", instanceName, text)
		}
	}
}

// validateTaskManager validates TaskManager state and returns an error result if invalid
// allowFailed: if true, allows restarting failed instances (for manual start)
//
//	if false, blocks failed instances (for scheduler auto-start)
func (s *SchedulerService) validateTaskManager(instanceName string, allowFailed bool) (tm *model.TaskManager, result *model.InstanceResult) {
	scheduler := model.GetScheduler()
	tm = scheduler.GetTaskManager(instanceName)

	if tm == nil {
		return nil, &model.InstanceResult{
			Name:     instanceName,
			TaskName: "",
			Success:  false,
			Error:    "TaskManager not found",
		}
	}

	// Check failed state based on context
	status, lastError := scheduler.TaskState(instanceName)
	if !allowFailed && status == model.StatusFailed {
		errMsg := lastError
		if errMsg == "" {
			errMsg = "Instance in failed state"
		}
		return tm, &model.InstanceResult{
			Name:     instanceName,
			TaskName: "",
			Success:  false,
			Error:    errMsg,
		}
	}

	return tm, nil
}

// StartOne runs tasks for a single instance. It keeps the queue as it is, so
// it is the entry of the run button, the tray and the API.
func (s *SchedulerService) StartOne(instanceName string) {
	s.startOne(instanceName, nil, nil)
}

// StartOneReserved runs the round that follows the reservation of a scheduled
// run. The reservation is dropped when the round does not begin.
func (s *SchedulerService) StartOneReserved(reservation *model.Reservation, instanceName string) {
	s.startOne(instanceName, reservation, nil)
	model.GetScheduler().ReleaseReservation(reservation)
}

// startOne runs tasks for a single instance and returns result. reservation is
// the reservation of a scheduled round or nil for a manual start.
func (s *SchedulerService) startOne(instanceName string, reservation *model.Reservation, round *model.Round) model.InstanceResult {
	// Allow manual restart of failed instances
	tm, errResult := s.validateTaskManager(instanceName, true)
	if errResult != nil {
		return *errResult
	}

	// Helper function to create error result
	failWithError := func(err error, taskName string) model.InstanceResult {
		s.stopOne(instanceName, err)
		return model.InstanceResult{
			Name:     instanceName,
			TaskName: taskName,
			Success:  false,
			Error:    err.Error(),
		}
	}

	// The round begins here or not at all: the instance is reserved for a
	// scheduled round, or it is running or updating.
	if err := model.GetScheduler().BeginRound(instanceName, reservation, round); err != nil {
		utils.Logger.Warnf("[%s]: not started: %v", instanceName, err)
		return model.InstanceResult{
			Name:     instanceName,
			TaskName: "",
			Success:  false,
			Error:    err.Error(),
		}
	}
	var istInfo model.InstanceInfo
	if err := istInfo.GetByName(instanceName); err != nil {
		return failWithError(fmt.Errorf("failed to get instance info: %w", err), "")
	}
	timeout := istInfo.InstanceTimeout
	ctx := context.Background()
	if timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, time.Duration(timeout)*time.Minute)
		defer cancel()
	}
	s.wsService.BroadcastState(instanceName, model.StatusRunning)
	s.wsService.BroadcastQueue(instanceName)

	for {
		queue := tm.GetTaskQueue()
		if len(queue.Waiting) == 0 {
			break
		}
		if ctx.Err() != nil {
			return failWithError(fmt.Errorf("instance timed out after %d minutes", timeout), queue.Running)
		}
		taskName := tm.SwitchRun()
		if taskName == "" {
			break
		}
		s.wsService.BroadcastQueue(instanceName)

		var istInfo model.InstanceInfo
		if err := istInfo.GetByName(instanceName); err != nil {
			return failWithError(fmt.Errorf("failed to get instance info: %w", err), taskName)
		}

		task := istInfo.GetTaskByName(taskName)
		if task == nil {
			return failWithError(fmt.Errorf("task not found: %s", taskName), taskName)
		}

		cmd := task.Command
		if strings.HasPrefix(task.Command, "py ") {
			pythonExec := utils.GetVenvPython(istInfo.EnvName)
			if pythonExec == "" {
				return failWithError(fmt.Errorf("failed to find python executable in venv: %s", istInfo.EnvName), taskName)
			}
			pythonExec, err := filepath.Abs(pythonExec)
			if err != nil {
				return failWithError(fmt.Errorf("failed to get absolute path: %w", err), taskName)
			}
			cmd = strings.Replace(task.Command, "py ", "\""+pythonExec+"\" ", 1)
		}

		utils.Logger.Infof("[%s]: Running task <%s>: %s", instanceName, taskName, cmd)
		if err := s.runCommand(ctx, tm, cmd, istInfo.WorkDir); err != nil {
			if errors.Is(err, ErrManualStop) {
				return model.InstanceResult{
					Name:     instanceName,
					TaskName: taskName,
					Success:  false,
					Error:    "Manually stopped",
				}
			}
			if errors.Is(err, context.DeadlineExceeded) {
				err = fmt.Errorf("instance timed out after %d minutes", timeout)
			}
			return failWithError(err, taskName)
		}

		utils.Logger.Infof("[%s]: task %s finished", instanceName, taskName)
	}

	tm.RemoveRun() // Clean up the last task
	// The round ran to its end: the queue with the finished tasks stays until
	// the next round starts.
	model.GetScheduler().RoundFinished(instanceName)
	s.UpdateInstanceStatus(instanceName, model.StatusPending)
	s.wsService.BroadcastQueue(instanceName)

	return model.InstanceResult{
		Name:     instanceName,
		TaskName: "", // Success - no specific failing task
		Success:  true,
		Error:    "",
	}
}

// StartAll starts tasks for all instances. It keeps the queues as they are.
func (s *SchedulerService) StartAll() error {
	return s.startAll(nil, false)
}

// StartAllReserved runs the round of all instances that follows the
// reservation of a scheduled run. The reservation lasts until the round ends.
func (s *SchedulerService) StartAllReserved(reservation *model.Reservation) {
	s.startAll(reservation, false)
}

// startAll starts tasks for all instances. reservation is the reservation of a
// scheduled round or nil for a manual start.
func (s *SchedulerService) startAll(reservation *model.Reservation, manual bool) error {
	s.roundMu.Lock()
	defer s.roundMu.Unlock()
	scheduler := model.GetScheduler()
	// A stopped round must finish process cleanup before a new round begins.
	if !scheduler.Running() && s.roundDone != nil {
		previous := s.roundDone
		s.roundMu.Unlock()
		<-previous
		s.roundMu.Lock()
	}
	round, err := scheduler.StartRound(reservation)
	if err != nil {
		utils.Logger.Warnf("Scheduler not started: %v", err)
		return err
	}
	if manual {
		scheduler.SetAutoClose(false)
	}
	done := make(chan struct{})
	s.roundDone = done
	s.runningChanged(true)
	s.wsService.BroadcastState("", model.StatusRunning)
	utils.Logger.Info("Scheduler started")

	var wg sync.WaitGroup

	// Get information for all instances
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		utils.Logger.Error("Failed to get all instances:", err)
		scheduler.FinishRound(round)
		s.runningChanged(false)
		s.wsService.BroadcastState("", model.StatusPending)
		close(done)
		return err
	}

	// Divide instances into foreground and background categories
	var foregroundTasks []string
	var backgroundTasks []string
	for _, ist := range instances {
		if !ist.Ready {
			continue
		}
		tm := scheduler.GetTaskManager(ist.Name)
		// A failed instance is skipped by a manual round. A scheduled round is
		// a new round and tries its enabled tasks again.
		status, _ := scheduler.TaskState(ist.Name)
		if tm == nil || (status == model.StatusFailed && reservation == nil) {
			utils.Logger.Infof("Skip failed/missing instance: %s", ist.Name)
			continue
		}

		if ist.Background {
			backgroundTasks = append(backgroundTasks, ist.Name)
		} else {
			foregroundTasks = append(foregroundTasks, ist.Name)
		}
	}
	utils.Logger.Infof("Background tasks (%d): %v", len(backgroundTasks), backgroundTasks)
	utils.Logger.Infof("Foreground tasks (%d): %v", len(foregroundTasks), foregroundTasks)

	// Initialize result tracking
	resultChan := make(chan model.InstanceResult, len(backgroundTasks)+len(foregroundTasks))

	// Handle background tasks
	if len(backgroundTasks) > 0 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.runBackgroundTasks(backgroundTasks, resultChan, reservation, round)
		}()
	}

	// Handle foreground tasks
	if len(foregroundTasks) > 0 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.runForegroundTasks(foregroundTasks, resultChan, reservation, round)
		}()
	}

	// Wait for all tasks to complete before stopping the scheduler
	go func() {
		wg.Wait()
		close(resultChan)

		// Collect results
		results := make([]model.InstanceResult, 0)
		for result := range resultChan {
			results = append(results, result)
		}

		s.roundMu.Lock()
		defer s.roundMu.Unlock()
		defer close(done)
		if !scheduler.FinishRound(round) {
			// Preserve the stopped-round event only while the scheduler is still idle.
			if !scheduler.Running() {
				s.wsService.BroadcastState("", model.StatusPending)
			}
			return
		}

		// Build notification result
		schedulerResult := s.buildSchedulerResult(results)

		// Send notification using injected service
		if s.notifService != nil {
			s.notifService.SendSchedulerNotification(&schedulerResult)
		}

		utils.Logger.Info("All tasks completed, stopping scheduler")
		s.runningChanged(false)
		scheduler.TriggerCloseFunc()
		s.wsService.BroadcastState("", model.StatusPending)
	}()
	return nil
}

// runWithCheck waits for instance updates to complete before execution and returns result
func (s *SchedulerService) runWithCheck(istName string, reservation *model.Reservation, round *model.Round) model.InstanceResult {
	scheduler := model.GetScheduler()
	for {
		if !scheduler.RoundRunning(round) {
			return model.InstanceResult{
				Name:     istName,
				TaskName: "",
				Success:  false,
				Error:    "Scheduler stopped",
			}
		}

		// A failed instance is not run again by a manual round. A scheduled
		// round is a new round: it prepares the queue, which clears the failure.
		_, errResult := s.validateTaskManager(istName, reservation != nil)
		if errResult != nil {
			utils.Logger.Warnf("Skip instance %s: %s", istName, errResult.Error)
			return *errResult
		}

		status, _ := scheduler.TaskState(istName)
		if status == model.StatusUpdating {
			select {
			case <-round.Done():
			case <-time.After(UpdateCheckInterval):
			}
			continue
		}

		return s.startOne(istName, reservation, round)
	}
}

// runBackgroundTasks executes background tasks concurrently with limit
func (s *SchedulerService) runBackgroundTasks(tasks []string, resultChan chan<- model.InstanceResult, reservation *model.Reservation, round *model.Round) {
	utils.Logger.Info("Starting background tasks")
	var wg sync.WaitGroup

	// Load max concurrent setting
	settings, err := model.LoadSettings()
	if err != nil {
		utils.Logger.Warn("Failed to load settings, using default concurrency")
		settings = &model.AppSettings{MaxBgConcurrent: 0}
	}
	maxConcurrent := settings.MaxBgConcurrent
	if maxConcurrent < 0 {
		maxConcurrent = 0 // Fallback to no limit
	}

	if maxConcurrent > 0 {
		utils.Logger.Infof("Max concurrent background tasks: %d", maxConcurrent)
	} else {
		utils.Logger.Info("Max concurrent background tasks: unlimited")
	}

	var semaphore chan struct{}
	if maxConcurrent > 0 {
		semaphore = make(chan struct{}, maxConcurrent)
	}

	for _, istName := range tasks {
		if !model.GetScheduler().RoundRunning(round) {
			return
		}

		wg.Add(1)
		go func(name string) {
			defer wg.Done()

			if semaphore != nil {
				semaphore <- struct{}{}
				defer func() { <-semaphore }()
			}

			result := s.runWithCheck(name, reservation, round)
			resultChan <- result
		}(istName)
	}

	wg.Wait()
	utils.Logger.Info("All background tasks completed")
}

// runForegroundTasks executes foreground tasks sequentially
func (s *SchedulerService) runForegroundTasks(tasks []string, resultChan chan<- model.InstanceResult, reservation *model.Reservation, round *model.Round) {
	utils.Logger.Info("Starting foreground tasks")
	scheduler := model.GetScheduler()

	for len(tasks) > 0 {
		allUpdating := true
		remainingTasks := make([]string, 0, len(tasks))

		for _, istName := range tasks {
			if !scheduler.RoundRunning(round) {
				return
			}

			// A failed instance is not run again by a manual round, see runWithCheck.
			_, errResult := s.validateTaskManager(istName, reservation != nil)
			if errResult != nil {
				utils.Logger.Warnf("Skip instance %s: %s", istName, errResult.Error)
				resultChan <- *errResult
				continue
			}

			status, _ := scheduler.TaskState(istName)
			if status == model.StatusUpdating {
				remainingTasks = append(remainingTasks, istName)
			} else {
				allUpdating = false
				result := s.startOne(istName, reservation, round)
				resultChan <- result
			}
		}

		tasks = remainingTasks
		if allUpdating && len(tasks) > 0 {
			utils.Logger.Debug("All remaining foreground tasks are updating, waiting...")
			select {
			case <-round.Done():
			case <-time.After(UpdateCheckInterval):
			}
		}
	}

	utils.Logger.Info("All foreground tasks completed")
}

// StopAll stops the scheduler and all tasks
func (s *SchedulerService) StopAll() {
	s.roundMu.Lock()
	utils.Logger.Info("Stopping all running instances...")
	scheduler := model.GetScheduler()

	// Stop the scheduler
	s.setRunning(false)
	done := s.roundDone
	s.wsService.BroadcastState("", model.StatusPending)

	// Get all instances
	var instances []model.InstanceInfo
	if err := model.GetAllInstances(&instances); err != nil {
		utils.Logger.Error("Failed to get all instances:", err)
		s.roundMu.Unlock()
		return
	}
	// Stop all running instances
	for _, ist := range instances {
		if scheduler.TaskRunning(ist.Name) {
			s.stopOne(ist.Name, nil)
		}
	}

	scheduler.TriggerCloseFunc()
	s.roundMu.Unlock()
	if done != nil {
		<-done
	}
}

// buildSchedulerResult builds the final scheduler result from instance results
func (s *SchedulerService) buildSchedulerResult(results []model.InstanceResult) model.SchedulerResult {
	schedulerResult := model.SchedulerResult{
		Success:      true,
		FailedCount:  0,
		SuccessCount: 0,
		TotalCount:   len(results),
		FailedNames:  make([]string, 0),
		Results:      results,
	}

	for _, result := range results {
		if result.Success {
			schedulerResult.SuccessCount++
		} else {
			schedulerResult.FailedCount++
			schedulerResult.FailedNames = append(schedulerResult.FailedNames, result.Name)
			schedulerResult.Success = false
		}
	}

	return schedulerResult
}
