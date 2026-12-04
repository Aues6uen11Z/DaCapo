package app

// TrafficLightRect is a rectangle in CSS pixels measured from the window's
// top-left corner.
type TrafficLightRect struct {
	X float64 `json:"X"`
	Y float64 `json:"Y"`
	W float64 `json:"W"`
	H float64 `json:"H"`
}
