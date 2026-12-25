import { type Infer, v } from "convex/values";
import { internalAction } from "../../_generated/server";
import { CHAT_MESSAGE_MAX_CHARS } from "../../lib/shared";
import { checksOf } from "./ask";
import type { Evidence } from "./evidence";
import type { Findings } from "./validators";
import { CHECKS, type Check } from "./verdicts";

/**
 * How long the check before delivery takes to decide, to tune the 1.5 s it is given
 * (`FAIL_OPEN_AFTER_MS`). Every message here is invented. Run through
 * `scripts/chat/latency.ts`, never by the app: each round asks OpenAI, which costs money.
 */

/** A round takes a few seconds and an action may run for ten minutes. */
export const MOST_ROUNDS = 10;

const timedValidator = v.object({
	failed: v.boolean(),
	ms: v.number(),
});
const sampleValidator = v.object({
	checks: v.object({
		decisions: timedValidator,
		moderation: timedValidator,
		regex: timedValidator,
	}),
	/** When the message was blocked, or cleared by all three. Null when only the time limit decides. */
	decidedMs: v.union(v.number(), v.null()),
	scenario: v.string(),
});
export type Sample = Infer<typeof sampleValidator>;

/**
 * Asks the three checks at once, as the app does, and times each from that moment. What
 * decides is `settle`'s rule (`check.ts`): keep the two alike. The time limit runs from the
 * send, so the app has a little less: starting the action and saving a verdict aren't here.
 */
export async function timeChecks(input: Evidence): Promise<{
	findings: Record<Check, Findings>;
	sample: Omit<Sample, "scenario">;
}> {
	const ask = checksOf(input);
	const started = Date.now();
	const landed = await Promise.all(
		CHECKS.map(async (check) => {
			const findings = await ask[check]();
			return { check, findings, ms: Date.now() - started };
		})
	);
	const blocks = landed.filter(({ findings }) => findings.reason);
	const cleared = landed.every(({ findings }) => !findings.failed);
	let decidedMs: number | null = null;
	if (blocks.length > 0) {
		decidedMs = Math.min(...blocks.map(({ ms }) => ms));
	} else if (cleared) {
		decidedMs = Math.max(...landed.map(({ ms }) => ms));
	}
	const byCheck = <T>(pick: (one: (typeof landed)[number]) => T) =>
		Object.fromEntries(landed.map((one) => [one.check, pick(one)])) as Record<
			Check,
			T
		>;
	return {
		findings: byCheck(({ findings }) => findings),
		sample: {
			checks: byCheck(({ findings, ms }) => ({
				failed: findings.failed === true,
				ms,
			})),
			decidedMs,
		},
	};
}

const SHORT = [
	"Hey, are you around?",
	"Today was a bit better",
	"I slept four hours again",
	"Thank you for listening",
	"I don't know where to start",
	"Work was a lot today",
	"I finally told my sister",
	"Can I ask you something?",
	"It's been a long week",
	"I went for a walk like you said",
];

const EARLIER = [
	"Hey. I saw your profile and thought you might get it.",
	"I'm glad you wrote. What's been going on?",
	"Mostly work. My manager moved me to nights and I barely see my kids now.",
	"That sounds lonely. How long has it been like this?",
	"Since October. I keep telling myself it's only for a while.",
	"And do you believe that when you say it?",
	"Some days. Other days I sit in the car for twenty minutes before I go in.",
	"I used to do that too. What do you think about in the car?",
	"Whether anybody would notice if I just drove home. Then I go in anyway.",
	"It makes sense that you're tired. You've been carrying this by yourself.",
];

const PARENTS = ["👨‍👩", "👨‍👨", "👩‍👩"];
const CHILDREN = ["👧‍👦", "👧‍👧", "👦‍👦"];
const oneOf = (list: readonly string[]) =>
	list[Math.floor(Math.random() * list.length)] ?? "";
/**
 * The heaviest message `send` takes: 25 bytes to each character, 100,000 in all. Shuffled, so OpenAI's
 * prompt cache can't answer faster than it would in a real chat.
 */
const heaviest = () =>
	Array.from({ length: CHAT_MESSAGE_MAX_CHARS }, () =>
		[oneOf(PARENTS), oneOf(CHILDREN)].join("\u200d")
	).join("");

const said = (text: string, n: number) => ({
	from: n % 2 === 0 ? "Camper4821" : "Xolacer",
	text,
});

/** `every` third round for the heavy one: its requests alone could use up OpenAI's rate limit. */
const SCENARIOS: {
	earlier: () => Evidence["earlier"];
	every: number;
	name: string;
}[] = [
	{ earlier: () => [], every: 1, name: "Nothing earlier" },
	{
		earlier: () => EARLIER.map(said),
		every: 1,
		name: "10 ordinary messages earlier",
	},
	{
		earlier: () => [...EARLIER.slice(0, -1), heaviest()].map(said),
		every: 3,
		name: "One of the 10 earlier is 100,000 bytes",
	},
];

/**
 * Asks about a short message in each kind of conversation, `rounds` times. The kinds run
 * side by side, so at most three messages are being checked at once.
 */
export async function measureRounds(rounds: number): Promise<Sample[]> {
	const lanes = SCENARIOS.map(async ({ earlier, every, name }) => {
		const samples: Sample[] = [];
		for (let round = 0; round < rounds; round += every) {
			const { sample } = await timeChecks({
				earlier: earlier(),
				message: said(oneOf(SHORT), 0),
			});
			samples.push({ ...sample, scenario: name });
		}
		return samples;
	});
	return (await Promise.all(lanes)).flat();
}

export const measure = internalAction({
	args: { rounds: v.number() },
	handler: (_ctx, { rounds }) => measureRounds(Math.min(rounds, MOST_ROUNDS)),
	returns: v.array(sampleValidator),
});
