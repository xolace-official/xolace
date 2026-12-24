import { describe, expect, it } from "vitest";
import { must } from "../test/must.helpers";
import {
	CONTACT_LEAK_BLOCKLIST,
	DESIRED_BLOCK_LIST_POLICY,
	planBlockList,
	planModerationPolicy,
} from "./streamSetup";

const DEV_POLICY_2026_09_11 = {
	ai_text_config: null,
	async: false,
	automod_toxicity_config: null,
	block_list_config: null,
	created_at: 1_789_100_358_665_493_000,
	key: "chat:messaging",
	llm_config: {
		async: false,
		enabled: false,
		rules: [{ action: "", label: "SCAM" }],
	},
	team: "",
	updated_at: 1_789_100_358_665_493_000,
};

describe("planModerationPolicy", () => {
	it("attaches both lists and carries the other engines' configs along, not the read-only fields", () => {
		const plan = planModerationPolicy(
			DEV_POLICY_2026_09_11,
			DESIRED_BLOCK_LIST_POLICY
		);
		expect(plan).toEqual({
			body: {
				block_list_config: DESIRED_BLOCK_LIST_POLICY,
				key: "chat:messaging",
				llm_config: DEV_POLICY_2026_09_11.llm_config,
			},
			from: null,
		});
	});

	it("a rule set by hand to remove is corrected", () => {
		const drifted = {
			...DEV_POLICY_2026_09_11,
			block_list_config: {
				enabled: true,
				rules: [
					{ action: "remove", name: "contact_leak" },
					{ action: "flag", name: "url_detection_v1" },
				],
			},
		};
		const plan = must(
			planModerationPolicy(drifted, DESIRED_BLOCK_LIST_POLICY),
			"a moderation plan"
		);
		expect(plan.from).toEqual(drifted.block_list_config);
		expect(plan.body.block_list_config).toEqual(DESIRED_BLOCK_LIST_POLICY);
	});
});

describe("planBlockList", () => {
	const desired = { name: "contact_leak", type: "regex", words: ["a", "b"] };

	it("creates when absent", () => {
		expect(planBlockList(undefined, desired)).toEqual({ op: "create" });
	});

	it("updates when the patterns drifted", () => {
		expect(planBlockList({ ...desired, words: ["a"] }, desired)).toEqual({
			from: ["a"],
			op: "update",
		});
	});

	it("recreates when the words match but the type drifted", () => {
		expect(planBlockList({ ...desired, type: "word" }, desired)).toEqual({
			from: { type: "word", words: ["a", "b"] },
			op: "recreate",
		});
	});
});

describe("CONTACT_LEAK_BLOCKLIST", () => {
	it("sends Stream the same four regexes", () => {
		expect(CONTACT_LEAK_BLOCKLIST.words).toEqual([
			String.raw`\+?\d[\d\s().-]{7,}\d`,
			String.raw`(^|\s)@[A-Za-z0-9_.]{3,}`,
			String.raw`(?i)\b(whatsapp|telegram|snapchat|instagram|insta)\b`,
			String.raw`(?i)\b(my|on|via)\s+(ig|snap|signal)\b`,
		]);
	});
});
