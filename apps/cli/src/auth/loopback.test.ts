import { afterEach, describe, expect, test } from "bun:test";
import type { Server } from "node:net";
import { type LoopbackListener, listenForCode } from "./loopback";

const TIMEOUT_MS = 5000;
const LOOPBACK_REDIRECT = /^http:\/\/127\.0\.0\.1:\d+\/callback$/;
let listener: LoopbackListener | undefined;
let blocker: Server | undefined;

afterEach(() => {
	listener?.stop();
	blocker?.close();
	listener = undefined;
	blocker = undefined;
});

const callback = (query: string) => {
	if (!listener) {
		throw new Error("no listener");
	}
	return fetch(`${listener.redirectUri}?${query}`);
};

// Port 0 everywhere: tests must not take the real 53682 from a running `xolace login`.
describe("listenForCode", () => {
	test("resolves with the code when the state matches", async () => {
		listener = listenForCode({ port: 0, state: "s1", timeoutMs: TIMEOUT_MS });
		expect(listener.redirectUri).toMatch(LOOPBACK_REDIRECT);
		const response = await callback("code=abc&state=s1");
		expect(response.status).toBe(200);
		expect(await listener.code).toBe("abc");
	});

	test("refuses a mismatched state but keeps waiting for the real redirect", async () => {
		listener = listenForCode({ port: 0, state: "s1", timeoutMs: TIMEOUT_MS });
		expect((await callback("code=evil&state=evil")).status).toBe(400);
		expect((await callback("error=access_denied&state=x")).status).toBe(400);
		await callback("code=abc&state=s1");
		expect(await listener.code).toBe("abc");
	});
});
