import { describe, expect, it } from "vitest";
import { type ConnectInputs, connectState } from "./connect-model";
import { CONVERSATIONS, NOW, SEEKER, STREAM } from "./dev/fixtures";

const inputs = (over: Partial<ConnectInputs> = {}): ConnectInputs => ({
	conversations: CONVERSATIONS,
	directory: undefined,
	filter: null,
	now: NOW,
	picked: null,
	presentSnapshot: null,
	status: SEEKER,
	stream: STREAM,
	...over,
});

describe("connectState", () => {
	it("loads until both status and the list are in, then honours the kill switch", () => {
		expect(connectState(inputs({ status: undefined })).phase).toBe("loading");
		expect(connectState(inputs({ conversations: undefined })).phase).toBe(
			"loading"
		);
		expect(connectState(inputs({ status: { enabled: false } })).phase).toBe(
			"disabled"
		);
	});
});
