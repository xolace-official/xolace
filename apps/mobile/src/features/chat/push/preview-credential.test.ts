/** What the phone's push code shows Xolace, and when the phone asks for it (ADR 0020). */
import { describe, expect, it, vi } from "vitest";
import { NOW } from "../dev/fixtures";
import {
	launch,
	leftBehind,
	ME,
	offlineAs,
	openedRiver,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
} from "../dev/phone";

const DAY = 24 * 60 * 60_000;
/** Where native code looks for it on an iPhone. */
const PLACE = "group.com.xolace.test xolace.chat-push xolace.chat-push";

const kept = (place = PLACE) => JSON.parse(phone.secure.get(place) ?? "null");
/** It has one, and Xolace takes it. */
const works = (pushToken = "token") => {
	const { credential } = kept() ?? {};
	return Boolean(credential) && credential === server.credentials[pushToken];
};
const asks = () => phone.issue.mock.calls.length;
/** The app has started, and registered for pushes. */
async function started(userId = ME, pushToken?: string) {
	const app = await launch(userId);
	await app.registers(pushToken);
	return app;
}

describe("the phone asks for a credential", () => {
	it("once it is registered for pushes, and keeps it where its push code reads it", async () => {
		const app = await launch(ME);
		expect(asks()).toBe(0);
		await app.registers();
		expect(works()).toBe(true);
		expect(kept()).toEqual({
			credential: expect.any(String),
			issuedAt: NOW.getTime(),
			owner: ME,
			pushToken: "token",
			url: "https://xolace.test",
		});
		expect(phone.accessible).toBe("once unlocked, on this phone only");
	});

	it("and keeps it outside any access group on Android, which has none", async () => {
		phone.os = "android";
		await started();
		expect(kept("xolace.chat-push xolace.chat-push")).not.toBeNull();
	});

	it("not again at the next starts", async () => {
		await started();
		await pass(7 * DAY - 1);
		await started();
		await started();
		expect(asks()).toBe(1);
	});

	it("again when it is a week old", async () => {
		const app = await started();
		await pass(7 * DAY - 1);
		await app.putInFront(false);
		await app.putInFront(true);
		expect(asks()).toBe(1);
		await pass(1);
		await app.putInFront(false);
		await app.putInFront(true);
		expect(asks()).toBe(2);
		expect(works()).toBe(true);
	});

	it("at once where the phone's clock was wrong when it got one", async () => {
		const ahead = { credential: "old", issuedAt: NOW.getTime() + 8 * DAY };
		phone.secure.set(
			PLACE,
			JSON.stringify({ ...ahead, owner: ME, pushToken: "token" })
		);
		await started();
		expect(works()).toBe(true);
	});

	it("when its push code has thrown it away, as the app comes to the front", async () => {
		const app = await started();
		await app.putInFront(false);
		phone.secure.delete(PLACE);
		await app.putInFront(true);
		expect(works()).toBe(true);
	});

	it.each(["{", "7", "null", "without"])(
		"when what is kept makes no sense: %s",
		async (saved) => {
			await started();
			const { credential, ...without } = kept();
			phone.secure.set(
				PLACE,
				saved === "without" ? JSON.stringify(without) : saved
			);
			await started();
			expect(credential).toBeDefined();
			expect(works()).toBe(true);
		}
	);

	it("when it has another push token", async () => {
		await started();
		await started(ME, "another");
		expect(works("another")).toBe(true);
	});

	it("one at a time, whatever makes it ask", async () => {
		const answers: (() => void)[] = [];
		const answer = phone.issue.getMockImplementation();
		phone.issue.mockImplementation(async (args) => {
			const said = await answer?.(args);
			await new Promise<void>((resolve) => answers.push(resolve));
			return said;
		});
		const app = await started();
		await app.registers();
		await app.putInFront(false);
		await app.putInFront(true);
		expect(asks()).toBe(1);
		for (const go of answers.splice(0)) {
			go();
		}
		await settle();
		for (const go of answers.splice(0)) {
			go();
		}
		await settle();
		expect(works()).toBe(true);
	});

	it("no more under a registration that was taken back while it waited", async () => {
		const answers: (() => void)[] = [];
		phone.issue.mockImplementation(
			() => new Promise((resolve) => answers.push(() => resolve(null)))
		);
		const app = await started();
		await app.registers("another");
		await app.unregisters("another");
		answers[0]?.();
		await settle();
		expect(asks()).toBe(1);
	});

	it("not where they turned notifications off before the phone was registered", async () => {
		const app = await launch(ME);
		const { registerPhone } = await import("@/lib/push-registration");
		let registered: (_: null) => void = () => undefined;
		const registering = registerPhone(
			vi.fn(
				() =>
					new Promise((resolve) => {
						registered = resolve;
					})
			) as unknown as Parameters<typeof registerPhone>[0],
			{ pushToken: "token" }
		);
		await app.unregisters();
		registered(null);
		await registering;
		await settle();
		expect(asks()).toBe(0);
		await app.registers();
		expect(works()).toBe(true);
	});

	it("for someone else, though the last one's couldn't be deleted", async () => {
		const app = await started();
		phone.deletes = () => {
			throw new Error("It broke");
		};
		await app.signedInAs(null);
		await app.signedInAs(SOMEONE_ELSE);
		await app.reopened();
		await app.registers();
		expect(kept().owner).toBe(SOMEONE_ELSE);
		expect(works()).toBe(true);
	});

	it("not once the connection drops, before the app says so", async () => {
		const app = await launch(ME);
		phone.notices = "not connected";
		await app.registers();
		expect(asks()).toBe(0);
		await app.comesBack();
		expect(works()).toBe(true);
	});

	it("not while it isn't connected, chat is off or they are banned", async () => {
		server.live = false;
		await started();
		server.live = true;
		server.banned = true;
		await started();
		server.banned = false;
		const app = await offlineAs(ME);
		await app.registers();
		expect(asks()).toBe(0);
		await app.comesBack();
		expect(works()).toBe(true);
	});
});

describe("an ask that goes wrong", () => {
	it("is made again when its answer got lost, and leaves the old one until then", async () => {
		await started();
		const before = kept();
		await pass(7 * DAY);
		server.losesAnswers = true;
		await started();
		expect(works()).toBe(false);
		expect(kept()).toEqual(before);
		server.losesAnswers = false;
		await pass(30_000);
		expect(works()).toBe(true);
	});

	it("is made less and less often", async () => {
		phone.issue.mockRejectedValue(new Error("Server Error"));
		await started();
		await pass(30_000);
		expect(asks()).toBe(2);
		await pass(30_000);
		expect(asks()).toBe(2);
		await pass(30_000);
		expect(asks()).toBe(3);
		await pass(DAY);
		expect(asks()).toBeLessThan(35);
	});

	it("is not made again until the phone is registered anew, where Xolace doesn't know it", async () => {
		const app = await started();
		await pass(7 * DAY);
		server.credentials.token = undefined;
		await app.putInFront(false);
		await app.putInFront(true);
		expect(kept()).toBeNull();
		await app.putInFront(false);
		await app.putInFront(true);
		await pass(DAY);
		expect(asks()).toBe(2);
		await app.registers();
		expect(works()).toBe(true);
	});

	it("doesn't wait where Android can't read what is kept, which it never will again", async () => {
		phone.os = "android";
		await started();
		phone.secureLocked = true;
		await started();
		expect(asks()).toBe(2);
	});

	it("waits for the phone to be unlocked", async () => {
		phone.secureLocked = true;
		await started();
		expect(asks()).toBe(0);
		phone.secureLocked = false;
		await pass(30_000);
		expect(works()).toBe(true);
	});
});

describe("an app that starts with notifications off, so it doesn't register", () => {
	const takesBack = async () => {
		const lib = await import("@/lib/push-registration");
		return lib.registeredToken() ?? lib.earlierToken();
	};

	it("still knows what to take the phone back by as they sign out", async () => {
		await started();
		const app = await launch(ME);
		await settle();
		expect(await takesBack()).toBe("token");
		await app.unregisters();
		expect(await takesBack()).toBeUndefined();
	});

	it("knows of none that was someone else's", async () => {
		await started();
		await launch(SOMEONE_ELSE);
		await settle();
		expect(await takesBack()).toBeUndefined();
	});

	it("goes by the new one once it registers", async () => {
		await started();
		await started(ME, "another");
		expect(await takesBack()).toBe("another");
	});
});

describe("the phone's credential goes", () => {
	it.each<[string, (app: Awaited<ReturnType<typeof launch>>) => Promise<void>]>(
		[
			["they log out", (app) => app.signedInAs(null)],
			["someone else signs in", (app) => app.signedInAs(SOMEONE_ELSE)],
			[
				"they are banned",
				async (app) => {
					server.banned = true;
					await app.update();
				},
			],
			["they turn notifications off", (app) => app.unregisters()],
		]
	)("when %s", async (_, happens) => {
		const app = await started();
		expect(kept()).not.toBeNull();
		await happens(app);
		expect(kept()).toBeNull();
	});

	it("with all else, and says so when it can't", async () => {
		await openedRiver();
		const app = await started();
		phone.deletes = (name) => {
			if (name === "xolace.chat-push") {
				throw new Error("It broke");
			}
		};
		await app.signedInAs(null);
		expect(phone.report).toHaveBeenCalledOnce();
		expect(leftBehind()).toEqual([PLACE]);
	});

	it("when someone else opens the app, though it never saw the last person leave", async () => {
		await started();
		await launch(SOMEONE_ELSE);
		expect(kept()).toBeNull();
	});

	it("and none that was still on its way is kept", async () => {
		const answers: (() => void)[] = [];
		const answer = phone.issue.getMockImplementation();
		phone.issue.mockImplementation(async (args) => {
			const said = await answer?.(args);
			await new Promise<void>((resolve) => answers.push(resolve));
			return said;
		});
		const leaves = [
			(app: Awaited<ReturnType<typeof launch>>) => app.signedInAs(null),
			(app: Awaited<ReturnType<typeof launch>>) => app.unregisters(),
		];
		for (const leave of leaves) {
			// biome-ignore lint/performance/noAwaitInLoops: one phone, one start after the other.
			const app = await started();
			expect(answers).toHaveLength(1);
			await leave(app);
			answers.splice(0)[0]?.();
			await settle();
			expect(kept()).toBeNull();
		}
	});

	it("and another is asked for once a ban is lifted", async () => {
		const app = await started();
		server.banned = true;
		server.credentials.token = "";
		await app.update();
		server.banned = false;
		await app.update();
		expect(works()).toBe(true);
	});
});
