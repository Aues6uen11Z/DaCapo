package model

// ReqFromLocal represents a request to create a new instance from a local disk template
type ReqFromLocal struct {
	InstanceName string `json:"instance_name" binding:"required"`
	TemplateName string `json:"template_name" binding:"required"`
	TemplatePath string `json:"template_path" binding:"required"`
}

// ReqFromTemplate represents a request to create a new instance from an existing template
type ReqFromTemplate struct {
	InstanceName string `json:"instance_name" binding:"required"`
	TemplateName string `json:"template_name" binding:"required"`
}

// ReqFromRemote represents a request to create a new instance from a remote git repository
type ReqFromRemote struct {
	InstanceName    string `json:"instance_name" binding:"required"`
	TemplateName    string `json:"template_name" binding:"required"`
	URL             string `json:"url" binding:"required"`
	Branch          string `json:"branch,omitempty"`
	LocalPath       string `json:"local_path" binding:"required"`
	TemplateRelPath string `json:"template_rel_path" binding:"required"`
}

// ReqUpdateInstance represents a request to update instance configuration
type ReqUpdateInstance struct {
	Menu  string `json:"menu" binding:"required"`
	Task  string `json:"task" binding:"required"`
	Group string `json:"group" binding:"required"`
	Item  string `json:"item" binding:"required"`
	Value any    `json:"value" binding:"required" jsonschema:"configuration value of any JSON type"`
}

// ReqUpdateQueue represents a request to update the homepage task queue
type ReqUpdateQueue struct {
	Queues map[string]TaskQueue `json:"queues" binding:"required"`
}

// ReqSchedulerState represents a request to start or stop task execution (type: "start" / "stop")
type ReqSchedulerState struct {
	Type         string `json:"type" binding:"required"`
	InstanceName string `json:"instance_name"`
}

type ReqSchedulerCron struct {
	CronExpr string `json:"cron_expr" binding:"required"`
}

// ReqUpdateOrder represents a request to update instance execution order
type ReqUpdateOrder struct {
	Names []string `json:"names" binding:"required"`
}

// Settings related requests
type ReqUpdateSettings struct {
	Language               string  `json:"language,omitempty"`
	RunOnStartup           *bool   `json:"runOnStartup,omitempty"`
	SchedulerCron          *string `json:"schedulerCron,omitempty"`
	SchedulerShortcut      *string `json:"schedulerShortcut,omitempty"`
	StopForegroundShortcut *string `json:"stopForegroundShortcut,omitempty"`
	AutoActionTrigger      *string `json:"autoActionTrigger,omitempty"`
	AutoActionCron         *string `json:"autoActionCron,omitempty"`
	AutoActionType         *string `json:"autoActionType,omitempty"`
	MaxBgConcurrent        *int    `json:"maxBgConcurrent,omitempty"`
	ServerChanSendKey      *string `json:"serverChanSendKey,omitempty"`
	ListenRemote           *bool   `json:"listenRemote,omitempty"`
	AccessToken            *string `json:"accessToken,omitempty"`
	AutoStart              *bool   `json:"autoStart,omitempty"`
	CloseAction            *string `json:"closeAction,omitempty"`
}
