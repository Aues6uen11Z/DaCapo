//go:build darwin

package app

/*
#cgo CFLAGS: -x objective-c
#import <Cocoa/Cocoa.h>

// trafficLightBox writes the box around the window's native buttons, in points,
// measured from the top-left of the content view.
static void trafficLightBox(double out[4]) {
	__block CGRect box = CGRectZero;
	void (^measure)(void) = ^{
		for (NSWindow *w in NSApplication.sharedApplication.windows) {
			NSButton *close = [w standardWindowButton:NSWindowCloseButton];
			NSButton *zoom = [w standardWindowButton:NSWindowZoomButton];
			if (close == nil) continue;
			NSRect r = zoom ? NSUnionRect(close.frame, zoom.frame) : close.frame;
			r = [close.superview convertRect:r toView:nil];
			NSRect content = w.contentView.frame;
			box = CGRectMake(r.origin.x - content.origin.x,
				content.origin.y + content.size.height - (r.origin.y + r.size.height),
				r.size.width, r.size.height);
			if (w.isVisible) break;
		}
	};
	if (NSThread.isMainThread) measure(); else dispatch_sync(dispatch_get_main_queue(), measure);
	out[0] = box.origin.x; out[1] = box.origin.y; out[2] = box.size.width; out[3] = box.size.height;
}
*/
import "C"

// TrafficLightRect reports where macOS placed the native traffic lights so the
// custom title bar can line up with them. The zero value means no such window.
func (a *App) TrafficLightRect() TrafficLightRect {
	var out [4]C.double
	C.trafficLightBox(&out[0])
	return TrafficLightRect{X: float64(out[0]), Y: float64(out[1]), W: float64(out[2]), H: float64(out[3])}
}
