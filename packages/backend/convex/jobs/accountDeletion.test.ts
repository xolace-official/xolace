// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { beginDeleting, settle } from "../test/deletion.helpers";
import { allScheduledCalls } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, pushNotificationsMock } from "../test/mocks.helpers";

/** What becomes of an account whose deletion stops half way (#1416). */

const HOUR = 3_600_000;
const FRAME = /\n\s+at .+accountDeletion/;
/** With a line in it that looks like one of a stack. */
const LINES = ["what they wrote", "    at home:10:30"];
const WORDS = `${LINES.join("\n")}\n`;

const h = vi.hoisted(() => ({
	fails: new Set<string>(),
	failsLast: new Set<string>(),
}));
vi.mock("../pieces/erasure", async (original) => {
	const real = await original<typeof import("../pieces/erasure")>();
	return {
		...real,
		drainPieces(...args: Parameters<typeof real.drainPieces>) {
			if (h.fails.has(args[1])) {
				throw new TypeError(`Can't delete "${WORDS}"`);
			}
			return real.drainPieces(...args);
		},
	};
});
vi.mock("../lib/aggregates", () => ({
	...aggregatesMock(),
	rankDelete: (_: unknown, profileId: string) =>
		h.failsLast.has(profileId)
			? Promise.reject(new TypeError(`Can't take out "${WORDS}"`))
			: Promise.resolve(),
}));
vi.mock("../lib/pushNotifications", (original) =>
	pushNotificationsMock(original)
);

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 29, 12) });
	h.fails.clear();
	h.failsLast.clear();
	logged = vi.spyOn(console, "error").mockReturnValue(undefined);
	return () => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	};
});

const statusOf = async ({ root, userId }: SeededUser) =>
	(await root.run((ctx) => ctx.db.get("users", userId)))?.accountStatus ??
	"gone";
/** What the cron does, that long after it last did. */
async function sweep({ root }: SeededUser, after = 2 * HOUR) {
	vi.setSystemTime(Date.now() + after);
	await root.mutation(internal.jobs.accountDeletion.purge, {});
	await settle();
}
const said = () =>
	logged.mock.calls
		.flat()
		.map((one: unknown) =>
			one instanceof Error ? `${one.message}\n${one.stack}` : String(one)
		)
		.join("\n");

describe("a deletion that stopped half way", () => {
	it("goes on once the step that failed works again", async () => {
		const user = await asNewUser();
		h.fails.add(user.profileId);
		await beginDeleting(user);
		await settle();
		expect(await statusOf(user)).toBe("purging");
		h.fails.clear();
		// It could still be at work.
		await sweep(user, HOUR / 2);
		expect(await statusOf(user)).toBe("purging");
		await sweep(user, HOUR / 2);
		expect(await statusOf(user)).toBe("gone");
	});

	it.each([
		["drainPieces", h.fails],
		["finalizePurge", h.failsLast],
	])(
		"says that %s stopped it and for which account, and nothing of what they wrote",
		async (step, fails) => {
			const user = await asNewUser();
			fails.add(user.profileId);
			await beginDeleting(user);
			await settle();
			expect(said()).toContain(`${user.userId} stopped at ${step}: TypeError`);
			for (const line of LINES) {
				expect(said()).not.toContain(line);
			}
			// Where it came from is still there.
			expect(said()).toMatch(FRAME);
		}
	);

	it("isn't taken for stopped while it is still at work", async () => {
		const { profileId, root, userId } = await asNewUser();
		await root.run(async (ctx) => {
			for (let n = 0; n < 150; n += 1) {
				await ctx.db.insert("consent_records", {
					consentLanguageVersion: "1.0",
					consentType: "nudge_delivery",
					createdAt: 0,
					emotionalProfileId: profileId,
					grantedAt: 0,
					status: "granted",
				});
			}
			await ctx.db.patch("users", userId, {
				accountStatus: "purging",
				updatedAt: Date.now() - 2 * HOUR,
			});
		});
		await root.mutation(internal.jobs.accountDeletion.purgeUser, { userId });
		await root.mutation(internal.jobs.accountDeletion.purge, {});
		const runs = (await allScheduledCalls(root)).filter(({ name }) =>
			name.endsWith("accountDeletion:purgeUser")
		);
		expect(runs).toHaveLength(1);
	});

	it("holds up nobody else, however many always fail", async () => {
		const first = await asNewUser(1);
		const users = [first];
		for (let n = 2; n <= 13; n += 1) {
			users.push(await asNewUser(n, first.root));
		}
		const [last] = users.slice(-1);
		for (const { profileId } of users) {
			h.fails.add(profileId);
		}
		for (const user of users) {
			await beginDeleting(user);
			vi.setSystemTime(Date.now() + 1000);
		}
		await settle();
		h.fails.delete(last?.profileId ?? "");
		// More of them fail than one run takes, and each goes to the back.
		await sweep(first);
		expect(await statusOf(last as SeededUser)).toBe("purging");
		await sweep(first);
		expect(await statusOf(last as SeededUser)).toBe("gone");
		expect(await statusOf(first)).toBe("purging");

		const fresh = await asNewUser(20, first.root);
		await beginDeleting(fresh);
		await settle();
		expect(await statusOf(fresh)).toBe("gone");
	});

	it("is done once, though more than one run of it was started", async () => {
		const user = await asNewUser();
		h.fails.add(user.profileId);
		await beginDeleting(user);
		await settle();
		h.fails.clear();
		vi.setSystemTime(Date.now() + 2 * HOUR);
		const run = () =>
			user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
				userId: user.userId,
			});
		await Promise.all([
			run(),
			run(),
			user.root.mutation(internal.jobs.accountDeletion.purge, {}),
		]);
		await settle();
		expect(await statusOf(user)).toBe("gone");
		expect(
			await user.root.run((ctx) =>
				ctx.db.query("clerk_user_deletions").collect()
			)
		).toHaveLength(1);
	});

	it("isn't taken up again for someone who signed in since", async () => {
		const user = await asNewUser();
		h.fails.add(user.profileId);
		await beginDeleting(user);
		await settle();
		h.fails.clear();
		await user.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await sweep(user);
		expect(await statusOf(user)).toBe("active");
	});
});
