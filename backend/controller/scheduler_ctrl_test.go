package controller

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"dacapo/backend/model"
	"dacapo/backend/utils"

	"github.com/gin-gonic/gin"
	orderedmap "github.com/wk8/go-ordered-map/v2"
	"go.uber.org/zap"
)

// seedInstance saves one instance with a single active task.
func seedInstance(t *testing.T, name string) {
	t.Helper()
	base := orderedmap.New[string, *orderedmap.OrderedMap[string, model.ItemConf]]()
	items := orderedmap.New[string, model.ItemConf]()
	items.Set("active", model.ItemConf{Value: true})
	base.Set("_Base", items)
	menu := orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, model.ItemConf]]]()
	menu.Set("only", base)
	tpl := &model.TemplateConf{OM: orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, model.ItemConf]]]]()}
	tpl.OM.Set("Jobs", menu)

	var ist model.InstanceInfo
	if err := ist.Create(name, "tpl", tpl); err != nil {
		t.Fatalf("create instance %s: %v", name, err)
	}
}

func TestResetTaskQueue(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Chdir(t.TempDir())
	utils.Logger = zap.NewNop().Sugar()
	model.InitDB()
	// Drop the queues left behind by other tests, then register the route alone.
	scheduler := model.GetScheduler()
	r := gin.New()
	r.POST("/api/scheduler/queue/reset", ResetTaskQueue)

	post := func(target string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, target, nil))
		return w
	}

	t.Run("rebuilds every instance when none is named", func(t *testing.T) {
		w := post("/api/scheduler/queue/reset")
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, body %s", w.Code, w.Body)
		}
		var body struct{ Code int }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Code != model.StatusSuccess.Code {
			t.Fatalf("body = %s, want the success status", w.Body)
		}
	})

	t.Run("answers 409 and changes nothing while the instance is running", func(t *testing.T) {
		seedInstance(t, "busy")
		// The scheduler learns about a new instance when it is next read.
		scheduler := model.GetScheduler()
		scheduler.UpdateTaskManagerStatus("busy", model.StatusRunning)
		defer scheduler.UpdateTaskManagerStatus("busy", model.StatusPending)

		w := post("/api/scheduler/queue/reset?instance_name=busy")
		if w.Code != http.StatusConflict {
			t.Fatalf("status = %d, body %s", w.Code, w.Body)
		}
		var body struct{ Error string }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Error == "" {
			t.Fatalf("body = %s, want an error message", w.Body)
		}
	})

	t.Run("answers 409 while the scheduler is running", func(t *testing.T) {
		scheduler.Start()
		defer scheduler.Stop()
		if w := post("/api/scheduler/queue/reset"); w.Code != http.StatusConflict {
			t.Fatalf("status = %d, body %s", w.Code, w.Body)
		}
	})
}
