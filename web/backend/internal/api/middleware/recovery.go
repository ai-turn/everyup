package middleware

import (
	"fmt"
	"log"
	"runtime"
	"runtime/debug"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/recover"
)

// Recovery returns recovery middleware configuration.
// Every panic logs one line with its cause, location, and request. The full stack
// trace follows only outside production to avoid info leakage.
func Recovery(serverMode string) fiber.Handler {
	return recover.New(recover.Config{
		EnableStackTrace: true, // turns the handler below on; the mode decides what it prints
		StackTraceHandler: func(c *fiber.Ctx, e interface{}) {
			// %q keeps multi-line panic values and decoded paths on one line.
			log.Printf("panic: %q at %s (%s %q)", fmt.Sprint(e), panicOrigin(), c.Method(), RedactPath(c.Path()))
			if serverMode != "production" {
				log.Printf("%s", debug.Stack())
			}
		},
	})
}

// panicOrigin returns the file:line that panicked: the first frame outside the
// runtime below runtime.gopanic. Call it only while recovering.
func panicOrigin() string {
	pcs := make([]uintptr, 32)
	frames := runtime.CallersFrames(pcs[:runtime.Callers(2, pcs)])
	panicking := false
	for {
		frame, more := frames.Next()
		if frame.Function == "runtime.gopanic" {
			panicking = true
		} else if panicking && !strings.HasPrefix(frame.Function, "runtime.") {
			return fmt.Sprintf("%s:%d", frame.File, frame.Line)
		}
		if !more {
			return "unknown"
		}
	}
}
