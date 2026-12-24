import { describe, expect, it } from "vitest";
import {
	extractErrorMessage,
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
});
