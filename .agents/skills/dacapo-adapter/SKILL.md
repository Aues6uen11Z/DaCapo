---
name: dacapo-adapter
description: Adapt any external project, CLI, or script to the DaCapo desktop launcher. Use when integrating a repository with DaCapo; creating or editing template.yml/template.json, DaCapo adapters or launchers, task commands, instance-config readers, i18n files, or remote-update instructions; or troubleshooting an existing DaCapo integration.
---

# DaCapo Project Adapter

Adapt projects without changing their existing business logic unless the project owner explicitly accepts that change. Prefer adding a small DaCapo-facing entry point and a template.

## 1. Inventory the target project first

Before writing files, identify and record:

1. Language/runtime, dependency file, and supported Python version.
2. Existing entry points and the exact command needed to run each useful task.
3. Native configuration format and whether the program accepts an external config path.
4. Which settings belong to the whole project and which belong to a task.
5. Whether the program writes configuration or state back to disk.
6. Secrets and credentials; their defaults must be empty.
7. Whether the repository is intended to be installed from remote by DaCapo.

Do not invent configuration semantics. Trace each exposed setting to the target project's parser or documentation. If two source files disagree, ask instead of choosing silently.

## 2. Choose the integration pattern

| Situation | Pattern | Result |
| --- | --- | --- |
| Program already accepts a JSON config path and the DaCapo value structure is sufficient | Direct reader | Template plus task command only |
| Native config is YAML/TOML/INI or has a different schema | Transient adapter | Read DaCapo JSON, convert, write a temporary native config, invoke the original entry point, clean up |
| Program mutates its native config or derives runtime state | Bidirectional adapter | Before execution, sync safe DaCapo values into native config; after execution, sync derived/read-only values back to DaCapo JSON |
| Target has generated/rich configuration metadata | Generated template | Generate DaCapo template and i18n from the source schema, but commit the generated result unless the project normally keeps generated files out |

For a simple integration, choose the first pattern that works. Do not add bidirectional synchronization speculatively.

## 3. Create the template

Create exactly one `template.yml`, `template.yaml`, or `template.json` in the directory the user will enter as DaCapo's `template_rel_path`. Preserve source order because DaCapo preserves map insertion order.

Use the four fixed layers:

```text
Menu -> Task -> Group -> Item
```

Minimal YAML shape:

```yaml
Project:
  General:
    _Base:
      work_dir:
        value: ./repos/<target-repo>
      config_path:
        value: ./repos/<target-repo>/dacapo/<suggested-instance>.json
    <GlobalGroup>:
      _help:
        value: Help shown at the top of this group.
      <setting>:
        type: input
        value: ""
        help: Explain the value and where to obtain it.
  Update:
    _Base:
      env_name:
        value: <shared-or-project-env>
      deps_path:
        value: requirements.txt
      python_version:
        value: "3.12"

<TaskMenu>:
  <Task>:
    _Base:
      active:
        value: true
      priority:
        value: 5
      command:
        value: py dacapo_main.py <config-path-or-task-argument>
    <TaskGroup>:
      <setting>:
        type: checkbox
        value: false
```

Rules:

- Only `Project.General` and `Project.Update` may appear under `Project`; they do not enter the task queue.
- Put project-wide settings under `Project.General`. Put task settings under a non-`Project` menu.
- Every executable task is a Task outside `Project` and needs `_Base.command`.
- Custom item types are only `input`, `select`, `checkbox`, `folder`, and `file`. A `select` needs a non-empty `option` list.
- `_Base` overrides DaCapo built-ins. `_help` displays group help; both are omitted from generated instance JSON.
- Do not use `Project`, `General`, `Update`, `_Base`, or `_help` as custom names.
- Keep `Project.Update._Base` for Python only. For other runtimes, leave its environment fields unset and document dependency installation separately.
- Use stable, quoted command paths. DaCapo parses the command with shell-like quoting and executes it with `work_dir` as the process working directory.
- A Python task only uses the DaCapo virtual environment when its command starts with `py `.
- Make `config_path` unique per instance and place it inside the target repository. Its parent directory must already exist; DaCapo links `instances/<instance>.json` to this path.
- Do not put secrets in template defaults or i18n files.

DaCapo generates the runtime config as values only, without `type`, `option`, `help`, `hidden`, or `disabled`. The adapter must read this JSON shape:

```json
{
  "Project": {
    "General": {
      "<GlobalGroup>": { "<setting>": "value" }
    }
  },
  "<TaskMenu>": {
    "<Task>": {
      "<TaskGroup>": { "<setting>": "value" }
    }
  }
}
```

DaCapo does not validate values. Validate required fields, numeric ranges, list syntax, paths, and enum values in the adapter or target program, then fail with an actionable message and a non-zero exit code.

## 4. Implement the adapter

Use the smallest language-native entry point that can reuse the target project's existing functions.

Adapter sequence:

1. Parse arguments, normally the DaCapo config path plus optional task name.
2. Load the DaCapo JSON with UTF-8.
3. Validate values before touching files or starting work.
4. Convert only the settings actually consumed by the selected task.
5. Invoke the target project's existing entry point or subprocess.
6. Return the target program's exit code to DaCapo.
7. Clean temporary files even on failure; preserve durable state only when the target project owns it.

If the target expects another format, write a temporary file rather than overwriting the user's native config. For bidirectional synchronization, compare template item metadata and never copy DaCapo metadata into native config. Sync project-generated values back only to items explicitly intended to be read-only or derived in the DaCapo template.

Avoid wrapping every task in one monolithic command when the target has distinct task boundaries. Distinct DaCapo Tasks let users choose activity and priority independently.

## 5. Add multilingual support only when needed

If target users need more than the template language, create `i18n/<language>.json` beside `template.*` using DaCapo's `Menu.tasks.groups.items` translation structure. Generate translations from committed template keys so no key is missing. Do not add localization solely to integrate with DaCapo.

## 6. Document remote installation

If the repository is public and should support DaCapo remote creation, add a short project README section containing:

1. Repository URL.
2. Recommended `local_path`.
3. `template_rel_path` containing `template.*`.
4. First update/check step.
5. Required changes to `config_path` and each task command for a new instance.
6. Minimal safe example values.
7. Any external runtime/tool the target project needs before execution.

For a private or local project, document local template creation instead.

## 7. Verify the integration

Run all checks that apply and report what was actually verified:

- Parse `template.yml|yaml|json`; assert every custom item has a known custom type and a value, and every select has options.
- Derive a sample DaCapo instance JSON manually from the template; confirm `_Base`, `_help`, and metadata are absent.
- Run the configured command from the configured `work_dir` with the sample JSON.
- Confirm invalid required input produces a clear non-zero failure.
- Create two sample config paths and confirm they cannot share mutable state by mistake.
- Confirm Python dependency installation uses `env_name`, `deps_path`, and `python_version`.
- Confirm secrets remain empty in committed files.
- Re-read the target project's diff; every added setting must map to a real setting or intentional adapter behavior.

Never claim a working integration from template inspection alone; execute at least one representative task command unless external hardware, credentials, or network access make that impossible. In that case state the blocking precondition exactly.
