package controller

import (
	"dacapo/backend/model"
	"net/http"

	"github.com/gin-gonic/gin"
)

// CheckAppUpdate starts the update process; progress is sent over WebSocket.
func CheckAppUpdate(c *gin.Context) {
	if err := Services.AppUpdaterService().Start(c.Query("manual") == "true"); err != nil {
		c.JSON(http.StatusOK, gin.H{
			"code":    model.StatusNetwork.Code,
			"message": model.StatusNetwork.Message,
			"detail":  err.Error(),
		})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "Update process started",
	})
}
