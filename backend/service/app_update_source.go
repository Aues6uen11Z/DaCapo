package service

import (
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/blang/semver"
	"github.com/fynelabs/selfupdate"
)

// updateSource implements the selfupdate.Source interface
type updateSource struct {
	client         *http.Client
	versionURL     string
	appURL         string
	currentVersion string
}

// Ensure updateSource implements the Source interface
var _ selfupdate.Source = (*updateSource)(nil)

// newUpdateSource creates a new custom Source
func newUpdateSource(currentVersion string) *updateSource {
	client := &http.Client{Timeout: 5 * time.Minute}
	versionURL, appURL := getAppUpdateURLs()

	return &updateSource{
		client:         client,
		versionURL:     versionURL,
		appURL:         appURL,
		currentVersion: currentVersion,
	}
}

// Get implements the Source.Get method
// Downloads the updated executable file
func (c *updateSource) Get(v *selfupdate.Version) (io.ReadCloser, int64, error) {
	resp, err := c.client.Get(c.appURL)
	if err != nil {
		return nil, 0, err
	}

	return resp.Body, resp.ContentLength, nil
}

// GetSignature implements the Source.GetSignature method
// Returns the content of ${URL}.ed25519
func (c *updateSource) GetSignature() ([64]byte, error) {
	// Assume the signature file URL is the executable file URL with ".ed25519" appended
	signatureURL := c.appURL + ".ed25519"

	resp, err := c.client.Get(signatureURL)
	if err != nil {
		return [64]byte{}, fmt.Errorf("failed to get signature: %w", err)
	}
	defer resp.Body.Close()

	if resp.ContentLength != 64 {
		return [64]byte{}, fmt.Errorf("ed25519 signature must be 64 bytes long, got %d", resp.ContentLength)
	}

	signatureBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return [64]byte{}, fmt.Errorf("failed to read signature: %w", err)
	}

	if len(signatureBytes) != 64 {
		return [64]byte{}, fmt.Errorf("ed25519 signature must be 64 bytes long, got %d", len(signatureBytes))
	}

	var signature [64]byte
	copy(signature[:], signatureBytes)

	return signature, nil
}

// LatestVersion implements the Source.LatestVersion method
// Gets the latest version information to determine if an update should be triggered
func (c *updateSource) LatestVersion() (*selfupdate.Version, error) {
	// Get remote version number
	remoteVersion, err := c.getRemoteVersion()
	if err != nil {
		return nil, fmt.Errorf("failed to get remote version: %w", err)
	}

	// Parse current version
	currentVersion, err := semver.Parse(c.currentVersion)
	if err != nil {
		return nil, fmt.Errorf("failed to parse current version: %w", err)
	}

	// Create version information, using version string and constructing a pseudo timestamp
	// If remote version is newer, return a more recent timestamp
	var versionTime time.Time
	if remoteVersion.GT(currentVersion) {
		versionTime = time.Now().UTC()
	} else {
		// Return an older timestamp to indicate no update needed
		versionTime = time.Unix(0, 0).UTC()
	}

	return &selfupdate.Version{
		Number: remoteVersion.String(),
		Date:   versionTime,
	}, nil
}

// getRemoteVersion gets the remote latest version number
func (c *updateSource) getRemoteVersion() (semver.Version, error) {
	resp, err := c.client.Get(c.versionURL)
	if err != nil {
		return semver.Version{}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return semver.Version{}, err
	}

	versionStr := strings.TrimSpace(string(body))
	return semver.Parse(versionStr)
}

// getAppUpdateURLs selects the Windows release mirror.
func getAppUpdateURLs() (string, string) {
	country, err := getCountry()
	if err != nil {
		log.Printf("Failed to get country: %v", err)
	}

	if country == "China" {
		return "https://gitee.com/aues6uen11z/da-capo/releases/download/latest/version.txt", "https://gitee.com/aues6uen11z/da-capo/releases/download/latest/DaCapo.exe"
	}
	return "https://github.com/Aues6uen11Z/DaCapo/releases/download/tools/version.txt", "https://github.com/Aues6uen11Z/DaCapo/releases/download/tools/DaCapo.exe"
}
