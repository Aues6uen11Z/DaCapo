package service

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"runtime"
)

const windowsAssets = runtime.GOOS == "windows"

// getCountry selects a release mirror based on the current country.
func getCountry() (string, error) {
	resp, err := http.Get("http://ip-api.com/json")
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	var result map[string]interface{}
	err = json.Unmarshal(body, &result)
	if err != nil {
		return "", err
	}

	country, ok := result["country"].(string)
	if !ok {
		return "", fmt.Errorf("failed to get country from response")
	}

	return country, nil
}
