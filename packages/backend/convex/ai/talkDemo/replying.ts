import { type Infer, v } from "convex/values";
import { resourceValidator } from "../../lib/validators";
import { providerName } from "../../talk/check";
import type { SafetyVerdict } from "../intake/reading";
import { stripAudioTags } from "../talk/audioTags";
import { buildDemoPrompt, type DemoPrompt } from "./prompt";

export interface DemoDeps {
	checkSafety: (text: string) => Promise<SafetyVerdict>;
	writeQuestion: (prompt: DemoPrompt) => Promise<string>;
}

/** The action's return: crisis support, or Flux's question (and its audio, when it was made). */
export const demoReplyValidator = v.union(
	v.object({
		resources: v.array(resourceValidator),
		route: v.literal("safety"),
		safeguardLevel: v.union(v.literal("elevated"), v.literal("crisis")),
	}),
	v.object({
		audioUrl: v.union(v.string(), v.null()),
		route: v.literal("reply"),
		text: v.string(),
	})
);

export type DemoReply = Infer<typeof demoReplyValidator>;
export type DemoTurn =
	| Extract<DemoReply, { route: "safety" }>
	| { route: "reply"; text: string };

export const FALLBACK_QUESTION =
	"Before we put a name on it: what part of that is still with you right now?";

const MAX_REPLY_CHARS = 240;

const LABELS =
	/\b(guilt|guilty|shame|ashamed|anxi(ety|ous)|depress\w*|grie(f|ving)|resent\w*|burn(ed|t)?[ -]?out|jealous\w*|envy|envious|lonel\w*|anger|angry|sad(ness)?|fear(ful)?|afraid|scared|frustrat\w*|overwhelm\w*|betray\w*|humiliat\w*|embarrass\w*|rejection|insecur\w*|panic\w*|sounds like you|you('re| are) feeling)\b/i;

const WRAPPING_QUOTES = /^["'“”‘’]+|["'“”‘’]+$/g;
const RUNS_OF_SPACE = /\s+/g;

export function cleanQuestion(raw: string): string | null {
	const text = stripAudioTags(raw)
		.replace(WRAPPING_QUOTES, "")
		.replace(RUNS_OF_SPACE, " ")
		.trim();
	const questions = text.split("?").length - 1;
	if (
		!text.endsWith("?") ||
		questions !== 1 ||
		text.length > MAX_REPLY_CHARS ||
		LABELS.test(text) ||
		providerName(text)
	) {
		return null;
	}
	return text;
}

export async function replyToLine(
	line: string,
	deps: DemoDeps
): Promise<DemoTurn> {
	const writer = deps.writeQuestion(buildDemoPrompt(line));
	writer.catch(() => undefined);

	const safety = await deps.checkSafety(line);
	if (safety.level === "elevated" || safety.level === "crisis") {
		return {
			resources: safety.resources,
			route: "safety",
			safeguardLevel: safety.level,
		};
	}
	const raw = await writer.catch((err: unknown) => {
		console.error("[talkDemo] writer failed", err);
		return "";
	});
	return { route: "reply", text: cleanQuestion(raw) ?? FALLBACK_QUESTION };
}
