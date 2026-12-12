package router

import (
	"bytes"
	"dacapo/backend/controller"
	"dacapo/backend/model"
	"dacapo/backend/utils"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

// authMiddleware enforces a bearer token if one is configured. When the token
// is empty it passes every request through, so local mode needs no credential.
func authMiddleware(token string) gin.HandlerFunc {
	if token == "" {
		return func(c *gin.Context) { c.Next() }
	}
	return func(c *gin.Context) {
		supplied := strings.TrimPrefix(c.GetHeader("Authorization"), "Bearer ")
		if supplied == "" {
			// WebSocket upgrade cannot set a custom header in browsers, so
			// it carries the token as a query parameter instead.
			supplied = c.Query("token")
		}
		if supplied != token {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}
		c.Next()
	}
}

func requestLogger() gin.HandlerFunc {
	return func(c *gin.Context) {
		// Read request body
		var bodyBytes []byte
		if c.Request.Body != nil {
			bodyBytes, _ = io.ReadAll(c.Request.Body)
		}

		// Restore body for next handlers
		c.Request.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))

		// Log request details
		if len(bodyBytes) > 0 {
			utils.Logger.Debugf("Request Body: %s", string(bodyBytes))
		}

		c.Next()
	}
}

func SetupRouter() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	gin.DefaultWriter = io.MultiWriter(utils.Logfile, os.Stdout)

	r := gin.New()
	r.Use(gin.LoggerWithFormatter(func(param gin.LogFormatterParams) string {
		return fmt.Sprintf("%s\tINFO\t%3d | %8s | %15s | %-7s %#v\n%s",
			param.TimeStamp.Format("2006-01-02 15:04:05"),
			param.StatusCode,
			param.Latency,
			param.Request.RemoteAddr,
			param.Method,
			param.Path,
			param.ErrorMessage,
		)
	}))
	r.Use(gin.Recovery())
	r.Use(cors.New(cors.Config{
		// http://wails.localhost is the Windows webview. The macOS and Linux
		// webview uses the custom scheme wails://localhost, which gin-cors only
		// accepts through AllowOriginFunc; without it the embedded UI gets 403.
		AllowOrigins:     []string{"http://wails.localhost", "http://wails.localhost:34115", "http://localhost:33204", "http://127.0.0.1:33204", "http://localhost:9245", "http://127.0.0.1:9245"},
		AllowOriginFunc:  func(origin string) bool { return origin == "wails://localhost" },
		AllowMethods:     []string{"GET", "POST", "DELETE", "PATCH", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Upgrade", "Connection", "Authorization", "Mcp-Session-Id", "Mcp-Protocol-Version", "Last-Event-ID"},
		ExposeHeaders:    []string{"Content-Length", "Mcp-Session-Id", "Mcp-Protocol-Version"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))
	// r.Use(requestLogger())

	settings, _ := model.LoadSettings()
	r.Any("/mcp", authMiddleware(settings.AccessToken), gin.WrapH(controller.NewMCPHandler()))

	api := r.Group("/api")
	api.Use(authMiddleware(settings.AccessToken))
	{
		ist := api.Group("/instance")
		{
			ist.POST("/local", controller.CreateIstFromLocal)
			ist.POST("/template", controller.CreateIstFromTemplate)
			ist.POST("/remote", controller.CreateIstFromRemote)
			ist.GET("", controller.GetAllInstances)
			ist.GET("/:instance_name", controller.GetInstance)
			ist.PATCH("/:instance_name", controller.UpdateInstance)
			ist.DELETE("/:instance_name", controller.DeleteInstance)
			ist.PATCH("/order", controller.UpdateInstanceOrder)
		}

		tpl := api.Group("/template")
		{
			tpl.GET("", controller.GetTemplate)
			tpl.DELETE("/:template_name", controller.DeleteTemplate)
		}

		scheduler := api.Group("/scheduler")
		{
			scheduler.PATCH("/queue", controller.UpdateTaskQueue)
			scheduler.POST("/queue/reset", controller.ResetTaskQueue)
			scheduler.PATCH("/state", controller.UpdateSchedulerState)
			scheduler.GET("/queue/:instance_name", controller.GetTaskQueue)
			scheduler.POST("/cron", controller.SetSchedulerCron)
		}

		api.POST("/app/check-update", controller.CheckAppUpdate)

		api.GET("/ws", controller.CreateWS)

		api.GET("/updater/:instance_name", controller.UpdateRepo)

		api.GET("/settings", controller.GetSettings)
		api.PATCH("/settings", controller.UpdateSettings)
	}

	// Expose the HTTP contract without auth for API inspection.
	r.GET("/api/openapi.json", controller.GetOpenAPI)

	return r
}
