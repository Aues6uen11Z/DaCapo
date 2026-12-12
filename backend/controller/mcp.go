package controller

import (
	"context"
	"dacapo/backend/model"
	"dacapo/backend/service"
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin/binding"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type instanceInput struct {
	InstanceName string `json:"instance_name" binding:"required" jsonschema:"instance name"`
}

type optionalInstanceInput struct {
	InstanceName string `json:"instance_name,omitempty" jsonschema:"omit to target all instances"`
}

type templateInput struct {
	TemplateName string `json:"template_name" binding:"required"`
}

type updateInstanceInput struct {
	instanceInput
	model.ReqUpdateInstance
}

func addTool[I any](server *mcp.Server, name, description string, readOnly bool, call func(I) (any, error)) {
	mcp.AddTool(server, &mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: readOnly}},
		func(_ context.Context, _ *mcp.CallToolRequest, input I) (*mcp.CallToolResult, any, error) {
			if err := binding.Validator.ValidateStruct(input); err != nil {
				return nil, nil, err
			}
			output, err := call(input)
			return nil, output, err
		})
}

func instanceCreated(status model.Status, err error) (any, error) {
	if err == nil {
		broadcastInstancesChanged()
	}
	return status, err
}

// NewMCPHandler shares services and validation with the HTTP controllers.
func NewMCPHandler() http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: "dacapo", Version: "1.0.0"}, &mcp.ServerOptions{
		Instructions: "Use get_instance to check execution state. Read local logs at logs/<instance_name>/<YYYY-MM-DD>.log relative to the DaCapo backend working directory; application logs are in logs/dacapo.log.",
		Capabilities: &mcp.ServerCapabilities{},
	})
	instances := Services.InstanceService()
	scheduler := Services.SchedulerService()
	addTool(server, "list_instances", "List instances with configuration, readiness and template errors.", true, func(struct{}) (any, error) {
		return getInstances("")
	})
	addTool(server, "get_instance", "Get one instance, including its execution state and configured log_path.", true, func(in instanceInput) (any, error) {
		return getInstances(in.InstanceName)
	})
	addTool(server, "create_local_instance", "Create an instance from a local template directory (absolute template_path).", false, func(in model.ReqFromLocal) (any, error) {
		return instanceCreated(instances.CreateFromLocal(in))
	})
	addTool(server, "create_template_instance", "Create an instance from an existing template.", false, func(in model.ReqFromTemplate) (any, error) {
		return instanceCreated(instances.CreateFromTemplate(in))
	})
	addTool(server, "create_remote_instance", "Clone a Git repository and create an instance from its template.", false, func(in model.ReqFromRemote) (any, error) {
		return instanceCreated(instances.CreateFromRemote(in))
	})
	addTool(server, "update_instance", "Update one configuration item by menu, task, group, item and value; use get_instance to discover the layout.", false, func(in updateInstanceInput) (any, error) {
		translation, status, err := instances.UpdateConfig(in.InstanceName, in.ReqUpdateInstance)
		return map[string]any{"code": status.Code, "message": status.Message, "translation": translation}, err
	})
	addTool(server, "delete_instance", "Delete an instance and its saved configuration; refused while busy.", false, func(in instanceInput) (any, error) {
		if err := instances.DeleteInstance(in.InstanceName); err != nil {
			return nil, err
		}
		broadcastInstancesChanged()
		return model.StatusSuccess, nil
	})
	addTool(server, "reorder_instances", "Set the display and execution order of instances.", false, func(in model.ReqUpdateOrder) (any, error) {
		return model.StatusSuccess, instances.UpdateOrder(in.Names)
	})
	addTool(server, "list_templates", "List available template names.", true, func(struct{}) (any, error) {
		names, err := model.GetAllTplNames()
		return map[string]any{"templates": names}, err
	})
	addTool(server, "delete_template", "Delete a template registration.", false, func(in templateInput) (any, error) {
		return model.StatusSuccess, model.DeleteTplInfoByName(in.TemplateName)
	})
	addTool(server, "start_scheduler", "Start one instance, or the global scheduler when instance_name is omitted.", false, func(in optionalInstanceInput) (any, error) {
		return model.StatusSuccess, scheduler.UpdateSchedulerState("start", in.InstanceName)
	})
	addTool(server, "stop_scheduler", "Stop one instance, or the global scheduler when instance_name is omitted.", false, func(in optionalInstanceInput) (any, error) {
		return model.StatusSuccess, scheduler.UpdateSchedulerState("stop", in.InstanceName)
	})
	addTool(server, "get_task_queue", "Get running, waiting and stopped tasks for one instance or all instances.", true, func(in optionalInstanceInput) (any, error) {
		if in.InstanceName == "" {
			return model.GetScheduler().GetTaskQueues(), nil
		}
		queue, ok := model.GetScheduler().GetTaskQueue(in.InstanceName)
		if !ok {
			return nil, fmt.Errorf("unknown instance: %s", in.InstanceName)
		}
		return queue, nil
	})
	addTool(server, "update_task_queue", "Adjust the in-memory queues using running, waiting and stopped task names.", false, func(in model.ReqUpdateQueue) (any, error) {
		scheduler.UpdateTaskQueue(in.Queues)
		return model.StatusSuccess, nil
	})
	addTool(server, "reset_task_queue", "Rebuild queues from saved active flags and priorities; refused while running or updating.", false, func(in optionalInstanceInput) (any, error) {
		names := []string{in.InstanceName}
		if in.InstanceName == "" {
			var err error
			names, err = model.GetAllIstNames()
			if err != nil {
				return nil, err
			}
		}
		return model.StatusSuccess, scheduler.ResetQueues(names)
	})
	addTool(server, "set_scheduler_cron", "Save a five-field scheduler cron rule; an empty cron_expr disables it.", false, func(in struct {
		CronExpr string `json:"cron_expr"`
	}) (any, error) {
		return model.StatusSuccess, scheduler.SetSchedulerCron(in.CronExpr)
	})
	addTool(server, "get_settings", "Get application settings.", true, func(struct{}) (any, error) {
		return service.GetSettings()
	})
	addTool(server, "update_settings", "Update only supplied settings; listener and access token changes require restarting DaCapo.", false, func(in model.ReqUpdateSettings) (any, error) {
		return model.StatusSuccess, service.UpdateSettings(&in)
	})
	addTool(server, "update_instance_repo", "Update an instance repository, environment and template.", false, func(in instanceInput) (any, error) {
		return Services.InstanceUpdaterService().UpdateRepo(in.InstanceName)
	})
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, nil)
}
