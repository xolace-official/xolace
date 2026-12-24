// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { asV2User, readContext, V1_ANSWERS } from "./fixtures.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

describe("intake/deferred.record", () => {
	it("never overwrites what a v1 user answered at intake", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.intake.complete, V1_ANSWERS);

		const result = await user.t.mutation(api.intake.deferred.record, {
			answer: { ageBracket: "under_18", question: "ageBracket" },
		});

		expect(result).toEqual({ recorded: false });
		expect((await readContext(user)).intake?.ageBracket).toBe("25_34");
	});

	it("refuses an unauthenticated caller", async () => {
		const user = await asV2User();

		await expectCode(
			() =>
				user.root.mutation(api.intake.deferred.record, {
					answer: { ageBracket: "18_24", question: "ageBracket" },
				}),
			"not_authenticated"
		);
	});
});
