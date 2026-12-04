package router

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestAuthMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(authMiddleware("secret"))
	r.GET("/ping", func(c *gin.Context) { c.String(200, "pong") })

	cases := map[string]int{
		"no header":     401,
		"wrong token":   401,
		"correct token": 200,
		"query token":   200,
	}
	for name, want := range cases {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/ping", nil)
		switch name {
		case "no header":
		case "wrong token":
			req.Header.Set("Authorization", "Bearer nope")
		case "correct token":
			req.Header.Set("Authorization", "Bearer secret")
		case "query token":
			req = httptest.NewRequest("GET", "/ping?token=secret", nil)
		}
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s: got %d want %d", name, w.Code, want)
		}
	}
}

func TestAuthMiddlewareEmptyTokenPassthrough(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(authMiddleware(""))
	r.GET("/ping", func(c *gin.Context) { c.String(200, "pong") })

	w := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/ping", nil)
	r.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("empty token should pass through, got %d", w.Code)
	}
}
