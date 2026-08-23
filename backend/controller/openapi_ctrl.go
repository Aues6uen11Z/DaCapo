package controller

import (
	_ "embed"
	"encoding/json"
	"net/http"

	"github.com/gin-gonic/gin"
	"gopkg.in/yaml.v3"
)

//go:embed openapi.yaml
var openapiYAML []byte

// openapiJSON is the YAML spec converted to JSON once at startup so the runtime
// endpoint serves one stable, machine-readable document.
var openapiJSON []byte

func init() {
	var v any
	if err := yaml.Unmarshal(openapiYAML, &v); err != nil {
		panic(err)
	}
	openapiJSON, _ = json.Marshal(v)
}

// GetOpenAPI serves the embedded OpenAPI contract as JSON without auth, so an
// AI agent can discover every endpoint from a running DaCapo instance.
func GetOpenAPI(c *gin.Context) {
	c.Header("Content-Type", "application/json")
	c.Writer.WriteHeader(http.StatusOK)
	c.Writer.Write(openapiJSON)
}
