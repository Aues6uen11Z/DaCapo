package controller

import (
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

// broadcastInstancesChanged notifies WebSocket clients that the instance set
// changed, so instances created or deleted through the API show up without a reload.
func broadcastInstancesChanged() {
	utils.GetWSManager().BroadcastJSON(model.RspUpdateMessage{Type: "instances_changed"})
}

func CreateIstFromLocal(c *gin.Context) {
	var req model.ReqFromLocal
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	instanceService := Services.InstanceService()
	if status, err := instanceService.CreateFromLocal(req); err != nil {
		c.JSON(http.StatusOK, gin.H{
			"code":    status.Code,
			"message": status.Message,
			"detail":  err.Error(),
		})
		utils.Logger.Errorf("[%s]: %v", req.InstanceName, err)
		return
	}

	broadcastInstancesChanged()
	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func CreateIstFromTemplate(c *gin.Context) {
	var req model.ReqFromTemplate
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	instanceService := Services.InstanceService()
	if status, err := instanceService.CreateFromTemplate(req); err != nil {
		c.JSON(http.StatusOK, gin.H{
			"code":    status.Code,
			"message": status.Message,
			"detail":  err.Error(),
		})
		utils.Logger.Errorf("[%s]: %v", req.InstanceName, err)
		return
	}

	broadcastInstancesChanged()
	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func CreateIstFromRemote(c *gin.Context) {
	var req model.ReqFromRemote
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	instanceService := Services.InstanceService()
	if status, err := instanceService.CreateFromRemote(req); err != nil {
		c.JSON(http.StatusOK, gin.H{
			"code":    status.Code,
			"message": status.Message,
			"detail":  err.Error(),
		})
		utils.Logger.Errorf("[%s]: %v", req.InstanceName, err)
		return
	}

	broadcastInstancesChanged()
	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func GetAllInstances(c *gin.Context) {
	response, err := getInstances("")
	if err != nil {
		utils.Logger.Error(err)
	}
	c.JSON(http.StatusOK, response)
}

func GetInstance(c *gin.Context) {
	response, err := getInstances(c.Param("instance_name"))
	if err != nil {
		utils.Logger.Errorf("[%s]: %v", c.Param("instance_name"), err)
	}
	c.JSON(http.StatusOK, response)
}

func getInstances(instanceName string) (model.RspGetInstance, error) {
	instanceService := Services.InstanceService()
	if instanceName == "" {
		workingTpl, ready, layout, translation, errMsgs, status, err := instanceService.GetAllInstances()
		if err != nil {
			return model.RspGetInstance{Code: status.Code, Message: status.Message, Detail: err.Error()}, err
		}
		return model.RspGetInstance{Code: model.StatusSuccess.Code, Message: model.StatusSuccess.Message,
			WorkingTemplate: workingTpl, Ready: ready, Layout: layout, Translation: translation, Errors: errMsgs}, nil
	}
	templateName, ready, layout, translation, errMsg, status, err := instanceService.GetSingleInstance(instanceName)
	if err != nil {
		return model.RspGetInstance{Code: status.Code, Message: status.Message, Detail: err.Error()}, err
	}
	errMsgs := map[string]string{}
	if errMsg != "" {
		errMsgs[instanceName] = errMsg
	}
	state, _ := model.GetScheduler().TaskState(instanceName)
	return model.RspGetInstance{Code: model.StatusSuccess.Code, Message: model.StatusSuccess.Message,
		WorkingTemplate: []string{templateName}, Ready: map[string]bool{instanceName: ready},
		Layout: map[string]any{instanceName: layout}, Translation: map[string]any{instanceName: translation},
		State: state, Errors: errMsgs}, nil
}

func UpdateInstance(c *gin.Context) {
	instanceName := c.Param("instance_name")

	var req model.ReqUpdateInstance
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	translation, status, err := Services.InstanceService().UpdateConfig(instanceName, req)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"code": status.Code, "message": status.Message, "detail": err.Error()})
		utils.Logger.Errorf("[%s]: %v", instanceName, err)
		return
	}
	if translation != nil {
		c.JSON(http.StatusOK, gin.H{"code": status.Code, "message": status.Message, "detail": "", "translation": translation})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

func DeleteInstance(c *gin.Context) {
	instanceName := c.Param("instance_name")

	instanceService := Services.InstanceService()
	if err := instanceService.DeleteInstance(instanceName); err != nil {
		status := model.StatusDatabase
		if errors.Is(err, model.ErrQueueBusy) {
			status = model.StatusBusy
		}
		c.JSON(http.StatusOK, gin.H{
			"code":    status.Code,
			"message": status.Message,
			"detail":  err.Error(),
		})
		utils.Logger.Errorf("[%s]: %v", instanceName, err)
		return
	}

	broadcastInstancesChanged()
	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}

// UpdateInstanceOrder updates the execution order of instances
func UpdateInstanceOrder(c *gin.Context) {
	var req model.ReqUpdateOrder
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format\n", err)
		return
	}

	instanceService := Services.InstanceService()
	if err := instanceService.UpdateOrder(req.Names); err != nil {
		c.JSON(http.StatusOK, gin.H{
			"code":    model.StatusDatabase.Code,
			"message": model.StatusDatabase.Message,
			"detail":  err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}
