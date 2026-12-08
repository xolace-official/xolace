// @vitest-environment edge-runtime
/**
 * `getActive` (B2): bounded and validated, answering the same shape at the
 * old path (`monthlyEvents:getActive`, still called by shipped builds) and
 * the new one. The upload → `imageUrl` handout is in admin/monthlyEvents.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

function addEvent(user: SeededUser, endDate: string, slug = endDate) {
	return user.root.run((ctx) =>
		ctx.db.insert("monthlyEvents", {
			body: "Body",
			editedBy: "user_admin_1",
			endDate,
			priority: 1,
			slug,
			startDate: endDate,
			title: slug,
		})
	);
}

describe("monthlyEvents/events.getActive", () => {
	it("answers the same at the old and the new path", async () => {
		const user = await asNewUser();
		await addEvent(user, "2026-06-30");
		const old = await user.t.query(api.monthlyEvents.getActive, {});
		const next = await user.t.query(api.monthlyEvents.events.getActive, {});
		expect(next).toEqual(old);
		expect(old).toHaveLength(1);
	});

	it("never hands a user the admin who edited the event", async () => {
		const user = await asNewUser();
		await addEvent(user, "2026-06-30");
		const [event] = await user.t.query(api.monthlyEvents.events.getActive, {});
		expect(event).toMatchObject({ endDate: "2026-06-30", title: "2026-06-30" });
		expect(event).not.toHaveProperty("editedBy");
		expect(event).not.toHaveProperty("imageStorageId");
	});

	it("needs a signed-in user", async () => {
		await expect(
			asUnauthed().query(api.monthlyEvents.events.getActive, {})
		).rejects.toThrow(/Not authenticated/);
	});
});
