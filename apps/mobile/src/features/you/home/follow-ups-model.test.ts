import { describe, expect, it } from "vitest";
import { FIXTURE_FOLLOW_UPS } from "@/features/you/home/dev/fixtures";
import {
	type FollowUpCard,
	followUpItems,
	lookOf,
} from "@/features/you/home/follow-ups-model";

const { open, history } = FIXTURE_FOLLOW_UPS;
const kinds = (items: ReturnType<typeof followUpItems>) =>
	items.map((i) => (i.kind === "header" ? i.title : i.kind));

describe("followUpItems", () => {
	it("skips history cards already pinned above", () => {
		const pinned = open.waiting[0] as FollowUpCard;
		const items = followUpItems(open, [pinned, ...history], true);
		expect(items.filter((i) => i.key === pinned._id)).toHaveLength(1);
	});

	it("is empty only once the history is exhausted", () => {
		const none = { upcoming: [], waiting: [] };
		expect(followUpItems(none, [], false)).toEqual([]);
		expect(kinds(followUpItems(none, [], true))).toEqual(["empty"]);
	});
});

describe("lookOf", () => {
	const waiting = open.waiting[0] as FollowUpCard;

	it("opens a check-in for a ready or shown card", () => {
		expect(lookOf(waiting).kind).toBe("check-in");
		expect(lookOf({ ...waiting, status: "shown" }).kind).toBe("check-in");
	});

	it("only closes a superseded card", () => {
		expect(lookOf({ ...waiting, status: "superseded" }).kind).toBe("close");
	});

	it("puts the answer beside a resolved card, quieter when dismissed or expired", () => {
		expect(lookOf(history[0] as FollowUpCard)).toMatchObject({
			answered: true,
			kind: "past",
		});
		expect(
			lookOf({ ...waiting, status: "resolved", userResponse: "dismissed" })
		).toMatchObject({ answered: false });
		expect(lookOf({ ...waiting, status: "expired" })).toMatchObject({
			answered: false,
		});
	});
});
