package controller

import (
	"dacapo/backend/model"
	"dacapo/backend/service"
	"dacapo/backend/utils"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// GetSettings retrieves application settings
func GetSettings(c *gin.Context) {
	response, err := service.GetSettings()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load settings"})
		utils.Logger.Error("Failed to load settings:", err)
		return
	}

	c.JSON(http.StatusOK, response)
}

// UpdateSettings updates application settings
func UpdateSettings(c *gin.Context) {
	var req model.ReqUpdateSettings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request format"})
		utils.Logger.Error("Invalid request format:", err)
		return
	}

	if err := service.UpdateSettings(&req); err != nil {
		message, _, _ := strings.Cut(err.Error(), ":")
		c.JSON(http.StatusInternalServerError, gin.H{"error": message})
		utils.Logger.Error(err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    model.StatusSuccess.Code,
		"message": model.StatusSuccess.Message,
		"detail":  "",
	})
}
