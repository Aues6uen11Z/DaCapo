## Table of Contents

- [Create Instance](#create-instance)
  - [Create from Local](#create-from-local)
  - [Create from Existing Template](#create-from-existing-template)
  - [Create from Remote](#create-from-remote)
- [Global Settings](#global-settings)
- [Task Settings](#task-settings)
- [Start Running](#start-running)
- [Closing the Window](#closing-the-window)

## Create Instance

### Create from Local

1. Click the gear icon in the bottom left corner to enter the settings page.
2. In the "Create New Instance" section, select "Create from Local".
3. Fill in the instance name and template name.
4. Browse local files to select the **directory** containing the layout parameter file.
5. Click "Create" in the bottom right corner.

### Create from Existing Template

1. Click the gear icon in the bottom left corner to enter the settings page.
2. In the "Create New Instance" section, select "Create from Existing Template" and choose the corresponding template.
3. Enter the instance name.
4. Click "Create" in the bottom right corner.

### Create from Remote

1. Click the gear icon in the bottom left corner to enter the settings page.
2. In the "Create New Instance" section, select "Create from Remote".
3. Fill in the instance name, template name, repository address, branch to pull, etc.
4. The local path refers to the target **directory** where the remote repository will be cloned, and the template path refers to the path of the template file relative to the repository root.
5. Click "Create" in the bottom right corner.

## Global Settings

Enter the first task group's first task page, which corresponds to the "General" task. Pay special attention to the "Basic Settings" group.

<img src="./images/6.png" alt="image-20250227201148607" style="zoom:50%;" />

## Task Settings

Then, starting from the second task group, set all task items, paying special attention to the "Task Settings" group. Changes to enablement and priority settings will take effect on the next startup.

<img src="./images/7.png" alt="image-20250227201230474" style="zoom:50%;" />

## Start Running

After all settings are completed, return to the homepage and check if the order of tasks in the waiting queue is appropriate. If you want to adjust, you can manually adjust the task order or move tasks to the termination queue. Tasks in the termination queue will no longer be executed.

A finished task moves to the termination queue and stays there with its result once the round is over; nothing runs again by itself. The next round prepares the queue by itself, so the app does not have to be restarted: a scheduled start (the instance cron or the scheduler cron) always runs every enabled task again by priority, and so does a manual start after a round that ran to its end. A manual start keeps the queue as it is in the other cases: after a manual stop it continues with the tasks that are still waiting, and after you dragged or moved tasks in the queue it runs your arrangement, including an empty waiting queue. A failed task is tried again by the next scheduled start; a manual retry only runs what is still waiting, so click the reset button next to "Move all to Stopped" in the waiting queue header to run the failed task again (the button is unavailable while the scheduler or the instance is running or updating). If the previous round is still running when the schedule fires, that run is skipped and tried again at the next scheduled time.

Once everything is ready, click the start button on the right side of the "Run" card to start a single instance. If there are multiple instances, you can execute them all at once using the start button in the left column. In this case, all foreground instances will be executed sequentially, and background instances will be executed concurrently. Foreground and background refer to whether the tasks in the instance occupy screen, keyboard, mouse, and other devices, and whether they can be fully executed in the background.

Note that an instance must be set to ready to be included in the one-click run.

![image-20250227201505051](./images/8.png)

You can observe the task execution status through the log panel, and the `logs/dacapo.log` file will also record some coarse-grained information. The log panel keeps up to 5000 lines and shows the latest 500 by default; click "Show N earlier lines" at the top to read older output. Timestamps, levels, paths, URLs and other tokens are coloured; the text itself is unchanged.

## Closing the Window

When you click the close button in the window title bar (or press Alt+F4 on Windows):

- Windows: the first time, DaCapo asks whether to "Close the window and keep running" or "Quit". Your choice is remembered and you are not asked again. To change it, go to "Settings → General → Close Window".
- macOS / Linux: closing the window keeps DaCapo running in the system tray (the menu bar on macOS), so scheduled tasks are not interrupted.

On every platform, use "Quit" in the tray menu (or Cmd+Q on macOS) to exit completely.
