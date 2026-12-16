// @vitest-environment edge-runtime
/**
 * What staff see and do with escalation events (#992): the queue, one
 * event, and mark reviewed. Events are written through
 * `escalation.events.create`. What can go wrong: a non-admin reads or
 * reviews them; the queue misfiles a reviewed event or misorders them; an
 * event doesn't say whose it is, so staff can't find the person; the list
 * says whose it is; a deleted account still reads as someone; a second
 * review overwrites the first; a pre-#772 row with no source breaks the
 * page.
 */
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	asUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const PAGE = { cursor: null, numItems: 20 };
const LINE = {
	label: "Ghana Mental Health Authority",
	priority: 2,
	source: "crisis_line" as const,
	type: "phone" as const,
	value: "+233 000 000 000",
};

async function raise(
	user: SeededUser,
	source: "telegram" | "letter" | "piece",
	createdAt: number
): Promise<Id<"escalation_events">> {
	vi.setSystemTime(createdAt);
	return await user.root.mutation(internal.escalation.events.create, {
		actionTaken: "resources_shown",
		emotionalProfileId: user.profileId,
		resourcesPresented: [LINE, "legacy-line"],
		source,
		triggerConfidence: 0.8,
		triggerEvidence: "Moderation: self-harm (0.80).",
		triggerType: "implicit_risk_language",
	});
}

/** Three events from one person, the newest last. */
async function seeded() {
	vi.useFakeTimers();
	const user = await asNewUser();
	const day = Date.UTC(2026, 11, 10);
	const telegram = await raise(user, "telegram", day);
	const letter = await raise(user, "letter", day + 1000);
	const piece = await raise(user, "piece", day + 2000);
	vi.useRealTimers();
	return { admin: asAdmin(1, user.root), letter, piece, telegram, user };
}

describe("admin/escalations", () => {
	it("refuses anyone without the admin role", async () => {
		const { user, telegram } = await seeded();
		const signedIn = asUser(1, user.root);
		await expect(
			signedIn.query(api.admin.escalations.list, { paginationOpts: PAGE })
		).rejects.toThrow();
		await expect(
			signedIn.query(api.admin.escalations.get, { eventId: telegram })
		).rejects.toThrow();
		await expect(
			signedIn.mutation(api.admin.escalations.markReviewed, {
				eventId: telegram,
			})
		).rejects.toThrow();
		await expect(
			asUnauthed().query(api.admin.escalations.list, { paginationOpts: PAGE })
		).rejects.toThrow();
	});

	it("lists every source newest first, and files a reviewed event apart", async () => {
		const { admin, letter, piece, telegram } = await seeded();
		await admin.mutation(api.admin.escalations.markReviewed, {
			eventId: letter,
		});

		const all = await admin.query(api.admin.escalations.list, {
			paginationOpts: PAGE,
		});
		expect(all.page.map((r) => [r._id, r.source, r.review])).toEqual([
			[piece, "piece", "unreviewed"],
			[letter, "letter", "reviewed"],
			[telegram, "telegram", "unreviewed"],
		]);

		const queue = await admin.query(api.admin.escalations.list, {
			paginationOpts: PAGE,
			review: "unreviewed",
		});
		expect(queue.page.map((r) => r._id)).toEqual([piece, telegram]);

		const done = await admin.query(api.admin.escalations.list, {
			paginationOpts: PAGE,
			review: "reviewed",
		});
		expect(done.page.map((r) => r._id)).toEqual([letter]);
	});

	it("shows an event's facts, the resources' labels and whose it is", async () => {
		const { admin, telegram, user } = await seeded();
		const event = await admin.query(api.admin.escalations.get, {
			eventId: telegram,
		});
		expect(event).toMatchObject({
			clerkUserId: makeIdentity(1).subject,
			profileId: user.profileId,
			resourcesPresented: [LINE.label, "legacy-line"],
			review: "unreviewed",
			source: "telegram",
			triggerConfidence: 0.8,
			triggerEvidence: "Moderation: self-harm (0.80).",
		});
		expect(event?.sessionId).toBeUndefined();
		expect(JSON.stringify(event)).not.toContain(LINE.value);
	});

	it("names the session a session event came from", async () => {
		const { admin, user } = await seeded();
		const sessionId = await seedSession(user.root, user.profileId);
		const eventId = await user.root.mutation(
			internal.escalation.events.create,
			{
				actionTaken: "crisis_line_presented",
				emotionalProfileId: user.profileId,
				resourcesPresented: [],
				sessionId,
				triggerConfidence: 0.9,
				triggerEvidence: "explicit",
				triggerType: "explicit_crisis_language",
			}
		);
		const event = await admin.query(api.admin.escalations.get, { eventId });
		expect(event?.sessionId).toBe(sessionId);
	});

	it("keeps whose it is out of the list", async () => {
		const { admin, user } = await seeded();
		const list = await admin.query(api.admin.escalations.list, {
			paginationOpts: PAGE,
		});
		expect(JSON.stringify(list)).not.toContain(user.profileId);
	});

	it("reads an event whose profile was stripped at deletion as no one", async () => {
		const { admin, telegram, user } = await seeded();
		await user.root.run((ctx) =>
			ctx.db.patch("escalation_events", telegram, {
				emotionalProfileId: undefined,
			})
		);
		const event = await admin.query(api.admin.escalations.get, {
			eventId: telegram,
		});
		expect(event?.profileId).toBeUndefined();
		expect(event?.clerkUserId).toBeUndefined();
	});

	it("reads a mistyped id as not found", async () => {
		const { admin } = await seeded();
		expect(
			await admin.query(api.admin.escalations.get, { eventId: "nope" })
		).toBeNull();
	});

	it("reads a row from before #772, with no source, as a session", async () => {
		const { admin, user } = await seeded();
		const old = await user.root.run((ctx) =>
			ctx.db.insert("escalation_events", {
				actionTaken: "crisis_line_presented",
				createdAt: 1,
				resourcesPresented: [],
				reviewedByHuman: false,
				triggerConfidence: 0.9,
				triggerEvidence: "old",
				triggerType: "explicit_crisis_language",
			})
		);
		const event = await admin.query(api.admin.escalations.get, {
			eventId: old,
		});
		expect(event?.source).toBe("session");
	});

	it("records the review once: who, when, trimmed notes", async () => {
		const { admin, telegram, user } = await seeded();
		const second = asAdmin(2, user.root);

		expect(
			await admin.mutation(api.admin.escalations.markReviewed, {
				eventId: telegram,
				notes: "  Resources were right for GH.  ",
			})
		).toEqual({ changed: true });
		expect(
			await second.mutation(api.admin.escalations.markReviewed, {
				eventId: telegram,
				notes: "overwrite",
			})
		).toEqual({ changed: false });

		const event = await admin.query(api.admin.escalations.get, {
			eventId: telegram,
		});
		expect(event?.review).toBe("reviewed");
		expect(event?.reviewerNotes).toBe("Resources were right for GH.");
		expect(event?.reviewedBy).toBeTruthy();
		expect(event?.reviewedAt).toBeTypeOf("number");
	});

	it("keeps no notes when they are blank, and refuses notes too long", async () => {
		const { admin, letter, piece } = await seeded();
		await admin.mutation(api.admin.escalations.markReviewed, {
			eventId: letter,
			notes: "   ",
		});
		const event = await admin.query(api.admin.escalations.get, {
			eventId: letter,
		});
		expect(event?.reviewerNotes).toBeUndefined();

		await expect(
			admin.mutation(api.admin.escalations.markReviewed, {
				eventId: piece,
				notes: "x".repeat(2001),
			})
		).rejects.toThrow();
	});
});
