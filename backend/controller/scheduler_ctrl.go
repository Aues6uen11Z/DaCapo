package controller

import (
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

// CreateWS establishes a unified WebSocket connection for all message types
func CreateWS(c *gin.Context) {
	upgrader := websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool {
			return true
		},
	}
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		utils.Logger.Error("Failed to upgrade websocket: ", err)
		return
	}
	// Create message handler function for app update responses
	messageHandler := func(msgType string, data map[string]any) {
		if msgType == "update_confirm_response" {
			if confirmed, ok := data["confirmed"].(bool); ok {
				HandleUpdateConfirmation(confirmed)
			}
		} else if msgType == "restart_confirm_response" {
			if confirmed, ok := data["confirmed"].(bool); ok {
				HandleRestartConfirmation(confirmed)
			}
		}
	}

	Services.WebSocketService().HandleConnection(conn, messageHandler)
}

// UpdateTaskQueue updates the task queue
func UpdateTaskQueue(c *gin.Context) {
	var req model.ReqUpdateQueue
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	Services.SchedulerService().UpdateTaskQueue(req.Queues)

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

// UpdateSchedulerState updates the scheduler state
func UpdateSchedulerState(c *gin.Context) {
	var req model.ReqSchedulerState
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	if err := Services.SchedulerService().UpdateSchedulerState(req.Type, req.InstanceName); err != nil {
		c.JSON(http.StatusOK, gin.H{"code": model.StatusBusy.Code, "message": model.StatusBusy.Message, "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

// ResetTaskQueue rebuilds the task queue from the database for the instance in
// the instance_name query, or for every instance when it is omitted. The
// request is refused while the scheduler or the instance is running or updating.
func ResetTaskQueue(c *gin.Context) {
	names := []string{c.Query("instance_name")}
	var err error
	if names[0] == "" {
		if names, err = model.GetAllIstNames(); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to list instances"})
			utils.Logger.Error("Failed to list instances:", err)
			return
		}
	}

	if err := Services.SchedulerService().ResetQueues(names); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, model.ErrQueueBusy) {
			status = http.StatusConflict
		}
		c.JSON(status, gin.H{"error": err.Error()})
		utils.Logger.Error("Failed to reset task queues:", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func GetTaskQueue(c *gin.Context) {
	instanceName := c.Param("instance_name")
	Services.SchedulerService().GetTaskQueue(instanceName)

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func SetSchedulerCron(c *gin.Context) {
	var req model.ReqSchedulerCron
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	if err := Services.SchedulerService().SetSchedulerCron(req.CronExpr); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		utils.Logger.Error("Failed to set scheduler cron:", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}
