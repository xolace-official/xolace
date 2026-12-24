import { describe, expect, it } from "vitest";
import {
	type AdoptedQuote,
	type HandoverDeps,
	handOver,
	readHandoverMemory,
} from "@/features/quotes/reminders/handover";

const TOKEN = "ExponentPushToken[a]";

function phone(
	o: {
		adopted?: AdoptedQuote;
		permitted?: boolean;
		token?: string | null;
		zone?: string | null;
		registerFails?: boolean;
		memory?: unknown;
	} = {}
) {
	const calls: string[] = [];
	const memory = readHandoverMemory(o.memory);
	const deps: HandoverDeps = {
		adopt: () => {
			calls.push("adopt");
			return Promise.resolve(
				o.adopted === undefined ? { enabled: true } : o.adopted
			);
		},
		handedOver: (id) => memory.handedOver.includes(id),
		markHandedOver: (id) => {
			memory.handedOver.push(id);
		},
		permitted: () => Promise.resolve(o.permitted ?? true),
		pushToken: () => Promise.resolve(o.token === undefined ? TOKEN : o.token),
		register: (pushToken) => {
			calls.push(`register:${pushToken}`);
			return o.registerFails
				? Promise.reject(new Error("offline"))
				: Promise.resolve();
		},
		saveTimezone: (zone) => {
			calls.push(`timezone:${zone}`);
			return Promise.resolve();
		},
		timezone: () => (o.zone === undefined ? "Africa/Lagos" : o.zone),
	};
	return { calls, deps, memory };
}

describe("handOver", () => {
	it("registers nothing when the daily quote wasn't adopted on", async () => {
		await Promise.all(
			[null, { enabled: false }].map(async (adopted) => {
				const { calls, deps, memory } = phone({ adopted });
				expect(await handOver("user_a", deps)).toBe("off");
				expect(calls).toEqual(["adopt"]);
				expect(memory.handedOver).toEqual(["user_a"]);
			})
		);
	});

	it("is done without permission, and never fetches a token for it", async () => {
		const { calls, deps, memory } = phone({ permitted: false });
		expect(await handOver("user_a", deps)).toBe("no_permission");
		expect(calls).toEqual(["adopt"]);
		expect(memory.handedOver).toEqual(["user_a"]);
	});

	it("does nothing for an account already handed over", async () => {
		const { calls, deps } = phone({ memory: { handedOver: ["user_a"] } });
		expect(await handOver("user_a", deps)).toBe("already");
		expect(calls).toEqual([]);
	});

	it("runs once more on a phone the first builds marked adopted", async () => {
		const { calls, deps } = phone({ memory: { adopted: true } });
		expect(await handOver("user_a", deps)).toBe("registered");
		expect(calls).toContain(`register:${TOKEN}`);
	});
});

describe("readHandoverMemory", () => {
	it("keeps the accounts handed over", () => {
		expect(readHandoverMemory({ handedOver: ["user_a", "user_b"] })).toEqual({
			handedOver: ["user_a", "user_b"],
		});
	});
});
