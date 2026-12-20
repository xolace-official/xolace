import type { Compounding } from "../../compounding/stretches";
import type { PremiumTier } from "../../lib/premium";
import type { SupportNeed } from "../providers/anthropic";
import type { CatalogEntry } from "./catalog";
import type { KindRecord } from "./history";
import { isTryThis } from "./tryThis";

const WHITESPACE_RUN = /\s+/;
const SECOND_SENTENCE = /[.!?]\s+[A-Z]/;
const SECOND_PERSON = /\byou(r|'re|'ve|'d)?\b/i;

export interface PathsPromptUnderstanding {
	granularLabel?: string;
	intensity: number;
	primaryEmotion: string;
	safeguardLevel?: string;
	specificity: number;
	supportNeed: SupportNeed;
	temporalContext?: string;
	thematicTags: string[];
	userLanguageTags: string[];
}

export type PromptCompounding = Pick<
	Compounding,
	"domain" | "state" | "returning"
> & {
	days: number;
	tendedBefore?: string[];
};

export interface PathsPromptContext {
	catalog: readonly CatalogEntry[];
	compounding?: readonly PromptCompounding[];
	history?: readonly KindRecord[];
	profile: string | null;
	tier: PremiumTier;
	understanding: PathsPromptUnderstanding;
}

export interface PickedTwig {
	actionType: string;
	order: number;
	why: string;
}

export type DropReason =
	| "unparseable"
	| "not_object"
	| "unknown_action_type"
	| "duplicate_action_type"
	| "second_try_this"
	| "why_missing"
	| "why_length"
	| "why_sentences"
	| "why_person"
	| "why_vocabulary"
	| "why_promise"
	| "over_max"
	| "unbindable";

export interface Dropped {
	actionType: string | null;
	reason: DropReason;
}

export const MIN_TWIGS = 2;
export const MAX_TWIGS = 4;
const WHY_MIN_WORDS = 8;
const WHY_MAX_WORDS = 32;

const BANNED_WHY =
	/\b(symptom|cop(e|es|ed|ing)\b|regulat|ground(ing|ed)\b|manag(e|es|ed|ing|eable)\b)/i;

const COMPOUNDING_WHY =
	/compound|\busual\b|\b(\d+|few|couple of) days\b|\b(\d+|a|one|two|three|four|five|six|several|few|couple of) (weeks?|months?)\b|\b(whole|full|entire|past) (weeks?|months?)\b|\b(weeks|months)\b/i;

const HISTORY_WHY =
	/\b\d+ (of|times)\b|\b(twice|(two|three|several|many) times)\b|\blast time\b/i;

const PROMISE_WHY =
	/\b(will|would|going to) (help|calm|ease|make|feel|work)\b|\byou('ll| will|'d| would) feel\b|\b(proven|guaranteed)\b/i;

export function buildPathsPrompt(ctx: PathsPromptContext): {
	system: string;
	user: string;
} {
	const system = `You choose what Xolace quietly offers a person after they have sat with a feeling. Xolace is a digital campfire, the fire helps someone see what they are carrying; it is not a therapist and never sounds like one.

Pick exactly ${MAX_TWIGS} actions from the catalog below that fit this person right now, order them, and for each write one "why" line the person will read under the action.

## The why line
- Second person, present tense.
- Names something they actually said or came back to in this session (their own words are listed under "their words").
- States plainly what the action is. Nothing more.
- One sentence, two beats, roughly 12–22 words.

## What NOT to do
- Do NOT promise an outcome or make a claim ("this will help", "you'll feel calmer", "proven to").
- Do NOT use clinical words, never anxiety, symptoms, cope, regulate, grounding, manage, or anything that sounds like a clinic.
- Do NOT label, or explain the person to themselves.
- Do NOT give advice, reassurance, or silver linings.
- Do NOT invent details they did not say.
- Do NOT write more than one sentence, and do NOT stack clauses to smuggle a second one in.
- Do NOT pick the same action twice, and do NOT pick an action that is not in the catalog.
- Do NOT pick two spoken support-audio actions (\`audio_topic_*\`) together, and do NOT pick two instrumental music actions (\`music_topic_*\`) together — vary it: one spoken and one music is good, or pair either with breathing or xolacer.
- Do NOT pick more than one off-app action (\`try_*\`). If you pick one, prefer one their past offers show they tended; otherwise fall back to general good practice for what this session holds.
- Do NOT pick "xolacer" unless they seem to want a person rather than a tool.
- Do NOT mention Xolace, the app, the model, or the catalog in the why line.
- Do NOT mention how long something has weighed on them, any number, or what is "usual" for them in the why line; "weighing on them lately" is background for your pick only.

## Output
Respond with ONLY a JSON array, no fences, no prose:
[{"actionType": "<catalog key>", "order": 1, "why": "..."}, ...]`;

	const offered = new Set(ctx.catalog.map((c) => c.actionType));
	const u = ctx.understanding;
	const compounding = ctx.compounding?.map((c) => ({
		...c,
		tendedBefore: c.tendedBefore?.filter((t) => offered.has(t)),
	}));
	const understandingBlock = [
		`- feeling: ${u.primaryEmotion}${u.granularLabel ? ` (${u.granularLabel})` : ""}`,
		`- intensity: ${u.intensity}/10, specificity: ${u.specificity}/10`,
		u.thematicTags.length > 0 ? `- themes: ${u.thematicTags.join(", ")}` : null,
		u.userLanguageTags.length > 0
			? `- their words: ${u.userLanguageTags.map((t) => `"${t}"`).join(", ")}`
			: null,
		u.temporalContext
			? `- focus: ${u.temporalContext.replace("_", " ")}`
			: null,
		compounding?.length
			? `- weighing on them lately: ${compounding.map(compoundingPhrase).join("; ")}`
			: null,
		`- support need: ${u.supportNeed}`,
	]
		.filter((line): line is string => !!line)
		.join("\n");

	const profileBlock = ctx.profile
		? `## What Xolace knows about this person over time\n${ctx.profile}`
		: "## What Xolace knows about this person over time\n(none yet, this is a first read)";

	const catalogBlock = ctx.catalog
		.map((c) => `- ${c.actionType}: ${c.modelDescription}`)
		.join("\n");

	const history = (ctx.history ?? []).filter((r) => offered.has(r.actionType));
	const historyBlock = history.length
		? `\n\n## How they've met past offers\nEach line is that action's own record, never a ranking against the others. Background for your pick only, never something the why line says.\n${history.map(kindPhrase).join("\n")}`
		: "";

	const user = `## This session\n${understandingBlock}\n\n${profileBlock}${historyBlock}\n\n## Catalog (${ctx.tier} member — every action is available)\n${catalogBlock}`;

	return { system, user };
}

function roughDuration(days: number): string {
	if (days < 7) {
		return "a few days";
	}
	if (days < 11) {
		return "about a week";
	}
	if (days < 60) {
		return `about ${Math.round(days / 7)} weeks`;
	}
	return `about ${Math.round(days / 30)} months`;
}

const compoundingPhrase = (c: PromptCompounding) =>
	[
		`${c.domain} for ${roughDuration(c.days)}`,
		c.state === "easing" ? "easing" : null,
		c.returning ? "returning" : null,
		c.returning && c.tendedBefore?.length
			? `tended when this weighed on them before: ${c.tendedBefore.join(", ")}`
			: null,
	]
		.filter((part): part is string => !!part)
		.join(", ");

function kindPhrase(r: KindRecord): string {
	const offered = r.tended + r.skipped + r.ignored;
	const rate =
		r.tended > 0
			? `tended ${r.tended} of ${offered} offered`
			: `passed on ${r.skipped} of ${offered} offered`;
	return `- ${r.actionType}: ${rate}${r.helped > 0 ? `, said it helped ${r.helped}` : ""}`;
}

function validateWhy(why: unknown): DropReason | null {
	if (typeof why !== "string" || !why.trim()) {
		return "why_missing";
	}
	const text = why.trim();
	const words = text.split(WHITESPACE_RUN).length;
	if (words < WHY_MIN_WORDS || words > WHY_MAX_WORDS) {
		return "why_length";
	}
	if (SECOND_SENTENCE.test(text)) {
		return "why_sentences";
	}
	if (!SECOND_PERSON.test(text)) {
		return "why_person";
	}
	if (
		BANNED_WHY.test(text) ||
		COMPOUNDING_WHY.test(text) ||
		HISTORY_WHY.test(text)
	) {
		return "why_vocabulary";
	}
	if (PROMISE_WHY.test(text)) {
		return "why_promise";
	}
	return null;
}

export function parsePathsResponse(
	raw: string,
	catalog: readonly CatalogEntry[]
): { twigs: PickedTwig[]; dropped: Dropped[] } {
	const dropped: Dropped[] = [];
	const start = raw.indexOf("[");
	const end = raw.lastIndexOf("]");
	let parsed: unknown;
	try {
		parsed = JSON.parse(
			start >= 0 && end > start ? raw.slice(start, end + 1) : raw
		);
	} catch {
		parsed = undefined;
	}
	if (!Array.isArray(parsed)) {
		return {
			dropped: [{ actionType: null, reason: "unparseable" }],
			twigs: [],
		};
	}

	const keys = new Set(catalog.map((c) => c.actionType));
	const seen = new Set<string>();
	const kept: PickedTwig[] = [];
	for (const item of parsed) {
		if (typeof item !== "object" || item === null) {
			dropped.push({ actionType: null, reason: "not_object" });
			continue;
		}
		const { actionType, order, why } = item as Record<string, unknown>;
		const key = typeof actionType === "string" ? actionType : null;
		if (!(key && keys.has(key))) {
			dropped.push({ actionType: key, reason: "unknown_action_type" });
			continue;
		}
		if (seen.has(key)) {
			dropped.push({ actionType: key, reason: "duplicate_action_type" });
			continue;
		}
		if (isTryThis(key) && kept.some((t) => isTryThis(t.actionType))) {
			dropped.push({ actionType: key, reason: "second_try_this" });
			continue;
		}
		const whyReason = validateWhy(why);
		if (whyReason) {
			dropped.push({ actionType: key, reason: whyReason });
			continue;
		}
		seen.add(key);
		kept.push({
			actionType: key,
			order:
				typeof order === "number" && Number.isFinite(order)
					? order
					: kept.length + 1,
			why: (why as string).trim(),
		});
	}

	kept.sort((a, b) => a.order - b.order);
	const twigs = kept
		.slice(0, MAX_TWIGS)
		.map((t, i) => ({ ...t, order: i + 1 }));
	for (const extra of kept.slice(MAX_TWIGS)) {
		dropped.push({ actionType: extra.actionType, reason: "over_max" });
	}
	return { dropped, twigs };
}
