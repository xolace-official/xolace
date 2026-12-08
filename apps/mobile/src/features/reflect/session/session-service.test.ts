import { describe, expect, it } from "vitest";
import {
	extractErrorMessage,
	isMaxRefinementError,
	isRateLimitMessage,
	projectScreen,
	type ServerSessionState,
} from "./session-service";
import type { ReflectionStateName } from "./types";

describe("projectScreen", () => {
	const table: [
		ServerSessionState,
		ReflectionStateName,
		boolean,
		ReflectionStateName | null,
	][] = [
		["initiated", "idle", false, null],
		["processing", "mirror", false, "processing"],
		["mirror_delivered", "processing", true, "escalation"],
		["confirmed", "mirror", false, "path-selection"],
		["error", "processing", false, "error"],
		["path_in_progress", "idle", false, null],
	];

	for (const [serverState, localScreen, escalation, expected] of table) {
		it(`(${serverState}, ${localScreen}, escalation=${escalation}) → ${expected}`, () => {
			expect(projectScreen(serverState, localScreen, escalation)).toBe(
				expected
			);
		});
	}
});

describe("isMaxRefinementError", () => {
	it("matches the typed ConvexError code", () => {
		const error = Object.assign(new Error("Server Error"), {
			data: {
				code: "max_refinement_turns",
				message: "Maximum refinement turns reached",
			},
		});
		expect(isMaxRefinementError(error)).toBe(true);
	});

	it("falls back to the legacy message substring", () => {
		expect(
			isMaxRefinementError(
				new Error("Uncaught Error: Maximum refinement turns reached")
			)
		).toBe(true);
	});

	it("rejects unrelated errors and non-errors", () => {
		expect(isMaxRefinementError(new Error("Not authenticated"))).toBe(false);
		expect(
			isMaxRefinementError(
				Object.assign(new Error("x"), { data: { code: "input_too_long" } })
			)
		).toBe(false);
		expect(isMaxRefinementError("Maximum refinement turns")).toBe(false);
		expect(isMaxRefinementError(null)).toBe(false);
	});
});

describe("extractErrorMessage — rate limit", () => {
	// Production scrubs the error *message* ("Server Error"); only ConvexError
	// `data` survives. Dev leaves the message intact, which is why this only
	// ever broke in prod.
	const prodRateLimitError = () =>
		Object.assign(
			new Error(
				"[CONVEX M(sessions:initiate)] [Request ID: abc123] Server Error"
			),
			{
				data: {
					kind: "RateLimited",
					name: "sessionInitiate",
					retryAfter: 120_000,
				},
			}
		);

	it("reads the rate limit off ConvexError data when the message is scrubbed", () => {
		const message = extractErrorMessage(prodRateLimitError());
		expect(isRateLimitMessage(message)).toBe(true);
	});

	it("reads the auth code off ConvexError data when the message is scrubbed", () => {
		expect(
			extractErrorMessage(
				Object.assign(new Error("[Request ID: abc] Server Error"), {
					data: { code: "not_authenticated", message: "Not authenticated" },
				})
			)
		).toBe("Your session expired. Please sign in again.");
	});
});

describe("isRateLimitMessage", () => {
	it("matches both rate-limit paths and nothing else", () => {
		expect(
			isRateLimitMessage(
				extractErrorMessage(new Error('RateLimited {"retryAfter":120000}'))
			)
		).toBe(true);
		expect(
			isRateLimitMessage(
				"You've reached the limit for reflections. Try again in 2 minutes."
			)
		).toBe(true);
		expect(isRateLimitMessage(extractErrorMessage(new Error("boom")))).toBe(
			false
		);
	});
});
