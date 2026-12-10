package utils

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"dacapo/backend/platform"
)

// toolInfo holds information about a managed external tool
type toolInfo struct {
	executable     string
	mutex          sync.Mutex
	downloadMutex  sync.Mutex
	downloadStatus string // not_started, downloading, completed, failed
}

var (
	gitTool = &toolInfo{downloadStatus: "not_started"}
	uvTool  = &toolInfo{downloadStatus: "not_started"}
)

// getOrDownloadTool is a generic function to find or download an external tool
func getOrDownloadTool(
	tool *toolInfo,
	toolName string,
	systemCmd string,
	bundledPath string,
	githubURL string,
	giteeURL string,
	windowsOnly bool,
) (string, error) {
	// Check cached path
	tool.mutex.Lock()
	if tool.executable != "" {
		tool.mutex.Unlock()
		return tool.executable, nil
	}
	tool.mutex.Unlock()

	// Try system command first
	if path, err := exec.LookPath(systemCmd); err == nil {
		tool.mutex.Lock()
		tool.executable = path
		tool.mutex.Unlock()
		Logger.Infof("Using system %s: %s", toolName, path)
		return path, nil
	}

	// Try bundled version
	if _, err := os.Stat(bundledPath); err == nil {
		absPath, err := filepath.Abs(bundledPath)
		if err == nil {
			tool.mutex.Lock()
			tool.executable = absPath
			tool.mutex.Unlock()
			Logger.Infof("Using bundled %s: %s", toolName, absPath)
			return absPath, nil
		}
	}

	// Check platform support
	if windowsOnly && runtime.GOOS != "windows" {
		return "", fmt.Errorf("%s not found and auto-download is only supported on Windows", toolName)
	}

	if runtime.GOOS != "windows" {
		return "", fmt.Errorf("%s is needed but not found", toolName)
	}

	// Handle concurrent downloads
	tool.downloadMutex.Lock()
	if tool.downloadStatus == "downloading" {
		tool.downloadMutex.Unlock()
		// Wait for download to complete
		return waitForDownload(tool, toolName)
	}

	tool.downloadStatus = "downloading"
	tool.downloadMutex.Unlock()

	// Download the tool
	Logger.Infof("%s not found, downloading...", toolName)
	if err := downloadAndExtractZip(toolName, githubURL, giteeURL); err != nil {
		tool.downloadMutex.Lock()
		tool.downloadStatus = "failed"
		tool.downloadMutex.Unlock()
		return "", fmt.Errorf("failed to download %s: %w", toolName, err)
	}

	// Verify after download
	if _, err := os.Stat(bundledPath); err == nil {
		absPath, err := filepath.Abs(bundledPath)
		if err == nil {
			tool.mutex.Lock()
			tool.executable = absPath
			tool.mutex.Unlock()
			tool.downloadMutex.Lock()
			tool.downloadStatus = "completed"
			tool.downloadMutex.Unlock()
			Logger.Infof("Downloaded and using %s: %s", toolName, absPath)
			return absPath, nil
		}
	}

	tool.downloadMutex.Lock()
	tool.downloadStatus = "failed"
	tool.downloadMutex.Unlock()
	return "", fmt.Errorf("%s executable not found after download", toolName)
}

// waitForDownload waits for an ongoing download to complete
func waitForDownload(tool *toolInfo, toolName string) (string, error) {
	for {
		tool.downloadMutex.Lock()
		status := tool.downloadStatus
		tool.downloadMutex.Unlock()

		switch status {
		case "completed":
			tool.mutex.Lock()
			path := tool.executable
			tool.mutex.Unlock()
			return path, nil
		case "failed":
			return "", fmt.Errorf("%s download failed", toolName)
		}
		time.Sleep(3 * time.Second)
	}
}

// downloadAndExtractZip downloads and extracts a zip file based on user's country
func downloadAndExtractZip(toolName, githubURL, giteeURL string) error {
	country, err := getCountry()
	if err != nil {
		Logger.Warnf("Failed to get country: %v, defaulting to GitHub", err)
		country = ""
	}

	var downloadURL string
	if country == "China" {
		downloadURL = giteeURL
		Logger.Infof("Downloading %s from Gitee (China mirror)", toolName)
	} else {
		downloadURL = githubURL
		Logger.Infof("Downloading %s from GitHub", toolName)
	}

	// Download the file
	resp, err := http.Get(downloadURL)
	if err != nil {
		return fmt.Errorf("failed to download: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("failed to download: HTTP %d", resp.StatusCode)
	}

	// Read the zip file into memory
	zipData, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to read zip data: %w", err)
	}

	// Extract zip file
	zipReader, err := zip.NewReader(bytes.NewReader(zipData), int64(len(zipData)))
	if err != nil {
		return fmt.Errorf("failed to read zip: %w", err)
	}

	// Extract filename from URL (e.g., "git.zip" -> "git", "uv.zip" -> "uv")
	urlParts := strings.Split(downloadURL, "/")
	zipFileName := urlParts[len(urlParts)-1]
	toolDirName := strings.TrimSuffix(zipFileName, ".zip")

	// Create subdirectory: tools/git, tools/uv, etc.
	targetDir := filepath.Join("tools", toolDirName)
	if err := os.MkdirAll(targetDir, 0755); err != nil {
		return fmt.Errorf("failed to create target directory: %w", err)
	}

	// Extract files
	for _, file := range zipReader.File {
		filePath := filepath.Join(targetDir, file.Name)

		if file.FileInfo().IsDir() {
			os.MkdirAll(filePath, file.Mode())
			continue
		}

		// Create parent directory if needed
		if err := os.MkdirAll(filepath.Dir(filePath), 0755); err != nil {
			return fmt.Errorf("failed to create directory: %w", err)
		}

		// Extract file
		outFile, err := os.OpenFile(filePath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, file.Mode())
		if err != nil {
			return fmt.Errorf("failed to create file: %w", err)
		}

		rc, err := file.Open()
		if err != nil {
			outFile.Close()
			return fmt.Errorf("failed to open zip file: %w", err)
		}

		_, err = io.Copy(outFile, rc)
		rc.Close()
		outFile.Close()

		if err != nil {
			return fmt.Errorf("failed to extract file: %w", err)
		}
	}

	Logger.Infof("%s downloaded and extracted successfully", toolName)
	return nil
}

// GetUVExecutable finds or downloads the uv executable
func GetUVExecutable() (string, error) {
	return getOrDownloadTool(
		uvTool,
		"UV",
		"uv",
		"tools/uv/uv.exe",
		"https://github.com/Aues6uen11Z/DaCapo/releases/download/tools/uv.zip",
		"https://gitee.com/aues6uen11z/da-capo/releases/download/tools/uv.zip",
		true, // Windows only
	)
}

// getGitExecutable finds or downloads the git executable
func getGitExecutable() (string, error) {
	return getOrDownloadTool(
		gitTool,
		"Git",
		"git",
		"tools/git/cmd/git.exe",
		"https://github.com/Aues6uen11Z/DaCapo/releases/download/tools/git.zip",
		"https://gitee.com/aues6uen11z/da-capo/releases/download/tools/git.zip",
		true, // Windows only
	)
}

// runGitCommand runs a git command in the specified directory
func runGitCommand(args []string, workDir string) error {
	gitPath, err := getGitExecutable()
	if err != nil {
		return err
	}

	repoURL := ""
	switch args[0] {
	case "clone":
		repoURL = args[len(args)-2]
	case "pull", "fetch":
		cmd := exec.Command(gitPath, "config", "--get", "remote.origin.url")
		cmd.Dir = workDir
		platform.ConfigureGitCommand(cmd)
		output, _ := cmd.Output()
		repoURL = strings.TrimSpace(string(output))
	}
	u, parseErr := url.Parse(repoURL)
	useMirrors := parseErr == nil && u.User == nil && u.Host == "github.com" &&
		(u.Scheme == "https" || u.Scheme == "http") && u.RawQuery == "" && u.Fragment == ""
	config := []string{}
	mirrors := []string{"https://gh-proxy.com", "https://ghproxy.net", "https://gh-proxy.org"}
	results := make(chan string, len(mirrors))
	if useMirrors {
		config = []string{"-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=15"}
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		// Keep all probe results for retries while the direct operation runs.
		for _, mirror := range mirrors {
			go func(dir string) {
				if probeGitRemote(ctx, gitPath, repoURL, mirror, dir) == nil {
					results <- mirror
				} else {
					results <- ""
				}
			}(workDir)
		}
	}
	mirror := ""
	run := func() error {
		cmd := exec.Command(gitPath, append(config, args...)...)
		cmd.Dir = workDir
		platform.ConfigureGitCommand(cmd)
		if mirror != "" {
			cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=", "SSH_ASKPASS=")
		}
		output, err := cmd.CombinedOutput()
		if err != nil {
			message := strings.TrimSpace(string(output))
			if mirror != "" {
				message = strings.ReplaceAll(message, mirror+"/", "")
			}
			return fmt.Errorf("%s: %w", message, err)
		}
		return nil
	}
	err = run()
	if err == nil || !useMirrors || !isGitNetworkError(err) {
		return err
	}
	directErr := err
	for range mirrors {
		mirror = <-results
		if mirror == "" {
			continue
		}
		// A failed submodule clone leaves the completed parent repository in place.
		if args[0] == "clone" {
			repoPath := args[len(args)-1]
			if _, statErr := os.Stat(filepath.Join(repoPath, ".git")); statErr == nil {
				workDir = repoPath
				args = []string{"submodule", "update", "--init", "--recursive"}
			}
		}
		config = gitMirrorArgs(mirror)
		err = run()
		if err == nil {
			return nil
		}
		if !isGitNetworkError(err) {
			return err
		}
	}
	return directErr
}

func gitMirrorArgs(mirror string) []string {
	return []string{
		"-c", "url." + mirror + "/https://github.com/.insteadOf=https://github.com/",
		"-c", "url." + mirror + "/https://github.com/.insteadOf=http://github.com/",
		// Never forward configured authentication to a third-party mirror.
		"-c", "credential." + mirror + ".helper=",
		"-c", "credential." + mirror + ".username=",
		"-c", "http.extraHeader=",
		"-c", "http." + mirror + ".extraHeader=",
		"-c", "core.askPass=",
		"-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=15",
	}
}

func probeGitRemote(ctx context.Context, gitPath, repoURL, mirror, workDir string) error {
	config := gitMirrorArgs(mirror)
	cmd := exec.CommandContext(ctx, gitPath, append(config, "ls-remote", repoURL, "HEAD")...)
	cmd.Dir = workDir
	cmd.WaitDelay = time.Second
	platform.ConfigureGitCommand(cmd)
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=", "SSH_ASKPASS=")
	output, err := cmd.CombinedOutput()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return fmt.Errorf("%s: %w", strings.TrimSpace(string(output)), err)
	}
	return nil
}

func isGitNetworkError(err error) bool {
	message := strings.ToLower(err.Error())
	for _, failure := range []string{
		"context deadline exceeded", "could not resolve host", "could not resolve proxy", "failed to connect", "couldn't connect",
		"connection timed out", "connection refused", "connection reset", "network is unreachable", "proxy connect aborted",
		"empty reply", "operation timed out", "operation too slow", "ssl connect error", "ssl_error_syscall",
		"transfer closed", "recv failure", "send failure", "http/2 stream",
		"unexpected disconnect", "early eof",
		"tls connection was non-properly terminated", "http 500", "http 502", "http 503", "http 504",
		"requested url returned error: 500", "requested url returned error: 502",
		"requested url returned error: 503", "requested url returned error: 504",
	} {
		if strings.Contains(message, failure) {
			return true
		}
	}
	return false
}

// GitClone clones a git repository
func GitClone(repoURL, localDir, branch string) error {
	parts := strings.Split(repoURL, "/")
	repoName := strings.TrimSuffix(parts[len(parts)-1], ".git")
	repoPath := filepath.Join(localDir, repoName)

	// Clone with submodules
	args := []string{"clone", "--recurse-submodules"}

	// Only specify branch if provided, otherwise use remote default
	if branch != "" {
		args = append(args, "--branch", branch)
	}

	args = append(args, repoURL, repoPath)

	if err := runGitCommand(args, ""); err != nil {
		return fmt.Errorf("failed to clone repository: %w", err)
	}

	// Add to safe.directory to avoid "dubious ownership" errors
	absRepoPath, err := filepath.Abs(repoPath)
	if err == nil {
		if err := runGitCommand([]string{"config", "--global", "--add", "safe.directory", absRepoPath}, ""); err != nil {
			Logger.Debugf("Failed to add repository to safe.directory (non-critical): %v", err)
		}
	}

	return nil
}

// GitPull pulls the latest changes from the remote repository
// If conflicts occur, it resets to the remote branch
func GitPull(repoPath string) error {
	if err := runGitCommand([]string{"pull", "origin"}, repoPath); err != nil {
		if strings.Contains(err.Error(), "Already up to date") {
			return nil
		}

		Logger.Warn("Pull failed due to conflicts, resetting to remote branch")
		runGitCommand([]string{"merge", "--abort"}, repoPath)
		// Fetch and reset to remote tracking branch
		if err = runGitCommand([]string{"fetch", "origin"}, repoPath); err != nil {
			return fmt.Errorf("failed to fetch: %w", err)
		}
		if err = runGitCommand([]string{"reset", "--hard", "@{u}"}, repoPath); err != nil {
			return fmt.Errorf("failed to reset to remote: %w", err)
		}
		Logger.Info("Successfully reset to remote branch")
	}

	return nil
}

// GetVenvPython returns the path to the Python executable in a virtual environment.
// It searches common locations for Python executables across different platforms and venv types.
func GetVenvPython(envName string) string {
	if envName == "" {
		return ""
	}

	possiblePaths := []string{
		filepath.Join("envs", envName, "Scripts", "python.exe"), // Windows venv
		filepath.Join("envs", envName, "bin", "python"),         // Unix venv
		filepath.Join("envs", envName, "python.exe"),            // Windows embed python
		filepath.Join("envs", envName, "python"),                // Unix embed python
	}

	for _, path := range possiblePaths {
		if _, err := os.Stat(path); err == nil {
			return path
		}
	}

	return ""
}
