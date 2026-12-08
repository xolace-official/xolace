// @vitest-environment edge-runtime
/**
 * `myConversations` (#377): the discriminated union that adds the synthetic
 * Xolace-channel row alongside ordinary `xolacer_conversations` rows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { seedConversation } from "./fixtures.helpers";
import { asNewUser } from "./harness.helpers";
import { aggregatesMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	process.env.XOLACER_CHAT_ENABLED = "true";
});

describe("myConversations (#377)", () => {
	it("keeps the always-on Xolace channel row when the xolacer kill switch is off, dropping only pair rows", async () => {
		const user = await asNewUser();
		await seedConversation(user.root, user.profileId, "resting");
		process.env.XOLACER_CHAT_ENABLED = "false";

		const rows = await user.t.query(api.xolacerChat.myConversations, {});

		expect(rows.map((row) => row.kind)).toEqual(["broadcast"]);
	});
});
