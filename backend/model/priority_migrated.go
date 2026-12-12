package model

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"

	"dacapo/backend/utils"

	orderedmap "github.com/wk8/go-ordered-map/v2"
	"gopkg.in/yaml.v3"
	"gorm.io/gorm"
)

// migratePriority upgrades pre-1.4.0 data before any scheduler or watcher starts.
func migratePriority() error {
	settings, err := LoadSettings()
	if err != nil {
		return err
	}
	if settings.PriorityMigrated {
		return nil
	}

	// Persist final values first so interrupted file/database writes can be replayed.
	journalPath := filepath.Join("instances", ".priority-migration")
	defer os.Remove(journalPath + ".tmp")
	var migration struct {
		Tasks   map[uint]uint
		Configs map[string]json.RawMessage
	}
	data, err := os.ReadFile(journalPath)
	if os.IsNotExist(err) {
		migration.Tasks = make(map[uint]uint)
		migration.Configs = make(map[string]json.RawMessage)
		var tasks []TaskInfo
		if err := db.Unscoped().Find(&tasks).Error; err != nil {
			return err
		}
		for _, task := range tasks {
			migration.Tasks[task.ID] = 31 - min(task.Priority, 31)
		}
		paths, err := GetConfigPaths()
		if err != nil {
			return err
		}
		for _, paths := range paths {
			path := paths[0]
			data, err := os.ReadFile(path)
			if os.IsNotExist(err) {
				continue
			}
			if err != nil {
				return err
			}
			conf := orderedmap.New[string, *orderedmap.OrderedMap[string, *orderedmap.OrderedMap[string, json.RawMessage]]]()
			if err := json.Unmarshal(data, conf); err != nil {
				return fmt.Errorf("%s: %w", path, err)
			}
			changed := false
			for menu := conf.Oldest(); menu != nil; menu = menu.Next() {
				if menu.Key == "Project" {
					continue
				}
				for task := menu.Value.Oldest(); task != nil; task = task.Next() {
					baseData, ok := task.Value.Get("_Base")
					if !ok {
						continue
					}
					base := orderedmap.New[string, json.RawMessage]()
					if err := json.Unmarshal(baseData, base); err != nil {
						return fmt.Errorf("%s task %s: %w", path, task.Key, err)
					}
					value, ok := base.Get("priority")
					if !ok {
						continue
					}
					var priority uint
					if err := json.Unmarshal(value, &priority); err != nil {
						return fmt.Errorf("%s task %s priority must be a non-negative integer", path, task.Key)
					}
					base.Set("priority", json.RawMessage(strconv.Itoa(31-int(min(priority, 31)))))
					baseData, err = json.Marshal(base)
					if err != nil {
						return err
					}
					task.Value.Set("_Base", baseData)
					changed = true
				}
			}
			if changed {
				data, err := json.MarshalIndent(conf, "", "  ")
				if err != nil {
					return err
				}
				migration.Configs[path] = data
			}
		}
		data, err = json.Marshal(migration)
		if err != nil {
			return err
		}
		if err := os.MkdirAll("instances", 0755); err != nil {
			return err
		}
		if err := os.WriteFile(journalPath+".tmp", data, 0600); err != nil {
			return err
		}
		if err := os.Rename(journalPath+".tmp", journalPath); err != nil {
			return err
		}
	} else if err != nil {
		return err
	} else if err := json.Unmarshal(data, &migration); err != nil {
		return err
	}

	settings.PriorityMigrated = true
	settingsData, err := yaml.Marshal(settings)
	if err != nil {
		return err
	}
	files := make(map[string]json.RawMessage, len(migration.Configs)+1)
	for path, data := range migration.Configs {
		files[path] = data
	}
	files[settingsFilePath] = settingsData
	// Stage every write before changing live data; read-only files must fail here.
	for path, data := range files {
		mode := os.FileMode(0600)
		file, err := os.OpenFile(path, os.O_WRONLY, 0)
		if err != nil && !os.IsNotExist(err) {
			return err
		}
		if err == nil {
			info, statErr := file.Stat()
			if err := file.Close(); err != nil {
				return err
			}
			if statErr != nil {
				return statErr
			}
			mode = info.Mode().Perm()
		}
		defer os.Remove(path + ".priority-migration.tmp")
		staged, err := os.OpenFile(path+".priority-migration.tmp", os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		if err := staged.Chmod(mode); err != nil {
			staged.Close()
			return err
		}
		_, writeErr := staged.Write(data)
		if err := staged.Close(); err != nil {
			return err
		}
		if writeErr != nil {
			return writeErr
		}
	}
	for path := range migration.Configs {
		if err := os.Rename(path+".priority-migration.tmp", path); err != nil {
			return err
		}
	}
	if err := db.Transaction(func(tx *gorm.DB) error {
		for id, priority := range migration.Tasks {
			if err := tx.Unscoped().Model(&TaskInfo{}).Where("id = ?", id).Update("priority", priority).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	if err := os.Rename(settingsFilePath+".priority-migration.tmp", settingsFilePath); err != nil {
		return err
	}
	if err := os.Remove(journalPath); err != nil {
		return err
	}
	utils.Logger.Infof("Migrated task priorities (%d tasks, %d config files)", len(migration.Tasks), len(migration.Configs))
	return nil
}
