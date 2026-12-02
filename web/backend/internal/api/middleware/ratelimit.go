package middleware

import (
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/limiter"

	"github.com/aiturn/everyup/internal/clientip"
)

// AuthRateLimiter returns a rate limiter for authentication endpoints.
// Limits to maxAttempts requests per window per IP address to prevent brute force attacks.
func AuthRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        5,
		Expiration: 15 * time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			return clientip.Of(c)
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"success": false,
				"error": fiber.Map{
					"code":    "RATE_LIMITED",
					"message": "Too many attempts. Please try again later.",
				},
			})
		},
	})
}

// AgentJoinRateLimiter protects the public one-time-code exchange endpoint.
// A separate limiter prevents installer retries from consuming login attempts.
func AgentJoinRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        10,
		Expiration: time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			return clientip.Of(c)
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"success": false,
				"error": fiber.Map{
					"code":    "RATE_LIMITED",
					"message": "Too many join attempts. Please try again later.",
				},
			})
		},
	})
}

// AuthLinkRateLimiter caps invite / reset link lookups per IP. A 32-byte token cannot be guessed;
// this only keeps a script from hammering bcrypt through the accept endpoint.
func AuthLinkRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        20,
		Expiration: 15 * time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			return "link:" + clientip.Of(c)
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"success": false,
				"error":   fiber.Map{"code": "RATE_LIMITED", "message": "Too many attempts. Please try again later."},
			})
		},
	})
}

// PushRateLimiter caps heartbeat signals per URL token, so a runaway loop cannot fill the check history.
func PushRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        30,
		Expiration: time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			return "push:" + c.Params("token")
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"ok": false, "error": "too many signals"})
		},
	})
}

// PublicStatusRateLimiter caps unauthenticated status page, logo and badge reads per IP. A page
// refreshes once a minute and badge proxies cache for a minute, so the cap leaves wide room.
func PublicStatusRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        120,
		Expiration: time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			return "status:" + clientip.Of(c)
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.SendStatus(fiber.StatusTooManyRequests)
		},
	})
}

// IngestRateLimiter returns a rate limiter for log/metric ingestion endpoints.
// Limits to maxRequests per window per API key (via IP fallback).
func IngestRateLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        600,
		Expiration: 1 * time.Minute,
		KeyGenerator: func(c *fiber.Ctx) string {
			// Use API key header if present, otherwise IP
			if auth := c.Get("Authorization"); auth != "" {
				return "apikey:" + auth
			}
			if apiKey := c.Get("X-API-Key"); apiKey != "" {
				return "apikey:" + apiKey
			}
			return clientip.Of(c)
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"success": false,
				"error": fiber.Map{
					"code":    "RATE_LIMITED",
					"message": "Rate limit exceeded. Please slow down.",
				},
			})
		},
	})
}
