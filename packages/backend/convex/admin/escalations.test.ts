// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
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
});
