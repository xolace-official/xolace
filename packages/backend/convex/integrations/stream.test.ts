import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	mintUserToken,
	USER_TOKEN_TTL_SECONDS,
	upsertStreamUsers,
} from "./stream";

const decodePayload = (jwt: string) => {
	const body = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
	return JSON.parse(Buffer.from(body, "base64").toString("utf8"));
};

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("mintUserToken", () => {
	const env = { ...process.env };
	beforeEach(() => {
		process.env.STREAM_API_KEY = "key";
		process.env.STREAM_API_SECRET = "secret";
	});
	afterEach(() => {
		process.env = { ...env };
	});

	it("carries a 30-day exp so a lost device stops reading on its own", async () => {
		const before = Math.floor(Date.now() / 1000);
		const payload = decodePayload(await mintUserToken("profile_1"));
		expect(payload.user_id).toBe("profile_1");
		expect(payload.exp).toBeGreaterThanOrEqual(before + USER_TOKEN_TTL_SECONDS);
		expect(payload.exp).toBeLessThanOrEqual(
			before + USER_TOKEN_TTL_SECONDS + 5
		);
	});
});

describe("once Stream has been deleted", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("nothing reaches Stream, whoever forgot to ask first", async () => {
		const reach = vi.fn(async () => Response.json({ users: {} }));
		vi.stubGlobal("fetch", reach);
		vi.stubEnv("STREAM_API_KEY", "key");
		vi.stubEnv("STREAM_API_SECRET", "secret");

		vi.stubEnv("STREAM_GONE", "true");
		await expect(upsertStreamUsers([{ id: "profile_1" }])).rejects.toThrow(
			"STREAM_GONE"
		);
		expect(reach).not.toHaveBeenCalled();

		vi.stubEnv("STREAM_GONE", "");
		await upsertStreamUsers([{ id: "profile_1" }]);
		expect(reach).toHaveBeenCalledOnce();
	});
});
