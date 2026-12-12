package model

type Status struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

var (
	StatusSuccess = Status{Code: 0, Message: "Success"}

	StatusFile      = Status{Code: 1001, Message: "File operation failed"}
	StatusDatabase  = Status{Code: 1002, Message: "Database error"}
	StatusDuplicate = Status{Code: 1003, Message: "Instance name already exists"}
	StatusGit       = Status{Code: 1004, Message: "Git repository operation failed"}
	StatusPython    = Status{Code: 1005, Message: "Python environment operation failed"}
	StatusNetwork   = Status{Code: 1006, Message: "Network operation failed"}
	StatusBusy      = Status{Code: 1007, Message: "Instance is busy"}
)

type RspGetInstance struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Detail  string `json:"detail"`

	WorkingTemplate []string        `json:"working_template"`
	Ready           map[string]bool `json:"ready"`
	Layout          any             `json:"layout"`
	Translation     any             `json:"translation"`
	State           string          `json:"state,omitempty"`

	// Instances with broken templates/configs get a fallback layout; Errors records the reason (instance name -> reason)
	Errors map[string]string `json:"errors,omitempty"`
}

type RspGetTemplate struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Detail  string `json:"detail"`

	Templates []string `json:"templates"`
}

type RspUpdateRepo struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Detail  string `json:"detail"`

	IsUpdated bool `json:"is_updated"`
}

type RspTaskQueue struct {
	Type         string    `json:"type"`
	InstanceName string    `json:"instance_name"`
	Queue        TaskQueue `json:"queue"`
}

type RspLogMessage struct {
	Type         string `json:"type"`
	InstanceName string `json:"instance_name"`
	Content      string `json:"content"`
}

type RspSchedulerState struct {
	Type         string `json:"type"`
	InstanceName string `json:"instance_name"`
	State        string `json:"state"`
}

type RspFileChange struct {
	Type         string `json:"type"`
	InstanceName string `json:"instance_name"`
	Filename     string `json:"filename"`
	Timestamp    int64  `json:"timestamp"`
}

// Settings response
type RspSettings struct {
	Language               string            `json:"language"`
	RunOnStartup           bool              `json:"runOnStartup"`
	SchedulerCron          string            `json:"schedulerCron"`
	SchedulerShortcut      string            `json:"schedulerShortcut"`
	StopForegroundShortcut string            `json:"stopForegroundShortcut"`
	ShortcutErrors         map[string]string `json:"shortcutErrors"`
	AutoActionTrigger      string            `json:"autoActionTrigger"`
	AutoActionCron         string            `json:"autoActionCron"`
	AutoActionType         string            `json:"autoActionType"`
	MaxBgConcurrent        int               `json:"maxBgConcurrent"`
	ServerChanSendKey      string            `json:"serverChanSendKey"`
	ListenRemote           bool              `json:"listenRemote"`
	AccessToken            string            `json:"accessToken"`
	AutoStart              bool              `json:"autoStart"`
	CloseAction            string            `json:"closeAction"`
}

// WebSocket message for app updates
type RspUpdateMessage struct {
	Type    string `json:"type"`
	Data    any    `json:"data"`
	Message string `json:"message,omitempty"`
}
