import { describe, expect, it } from "vitest";
import { NOW } from "../dev/fixtures";
import { postView } from "./channel-model";

const HOUR = 3_600_000;
const US = { hour12: true, locale: "en-US" };

describe("postView's kinds", () => {
	const at = new Date(NOW - 2 * HOUR).toISOString();
	const text = "Quiet hours\n\nNudges wait until morning.";
	const reaction_groups = { hug: { count: 3 } };

	it("keeps none of a removed post: no words, no reactions", () => {
		for (const removed of [
			{ type: "deleted" },
			{ deleted_at: at, type: "regular" },
		]) {
			const v = postView(
				{ created_at: at, reaction_groups, text, ...removed },
				NOW,
				US
			);
			expect(v).toMatchObject({
				body: "",
				edited: false,
				kind: "deleted",
				reactions: [],
				title: null,
			});
		}
	});
});
