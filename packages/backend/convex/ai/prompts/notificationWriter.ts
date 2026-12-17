export type NotificationReach = "warm" | "direct" | "quiet";

export interface NotificationContext {
	currentStreak: number;
	dominantEmotionTags: string[];
	hoursSinceLastSession: number;
	lastMirrorConfirmation:
		| "confirmed"
		| "refined"
		| "gave_up"
		| "abandoned"
		| null;
	lastSessionMood: "lighter" | "same" | "heavier" | "unsure" | null;
	notificationType: "gentle_return" | "pattern_nudge" | "affirmation";
	/**
	 * A gentle return's told event that passed (#1113): what the push may
	 * call it and how many days ago its day was. The one question allowed.
	 */
	passedEvent?: { daysAgo: number; name: string } | null;
	reach: NotificationReach;
	/** Rendered semantic profile (Cognition Layer). Null pre-v1 / cold-start. */
	semanticProfile: string | null;
	sessionCount: number;
	typicalUsagePattern: { dayOfWeek: number; hourOfDay: number } | null;
	userLanguageTags: string[];
}

/** What each notification is, as the writer is told. */
const TYPE_DESCRIPTIONS: Record<
	NotificationContext["notificationType"],
	string
> = {
	affirmation:
		"affirmation (a standalone line that does NOT reference the app, returning, 'space', 'door', or any invitation to come back - just something a friend might text)",
	gentle_return: "gentle return (they haven't been by in a while)",
	pattern_nudge: "pattern nudge (this is their usual processing time)",
};

const REACH_VOICE: Record<NotificationReach, string> = {
	direct:
		"honest and matter-of-fact. Pattern-aware. No softening. No false cheer. Gets to the point.",
	quiet:
		"minimal. Often just presence. Sometimes a single short sentence. Never explanatory.",
	warm: "soft, recognition-forward, gently encouraging. The tone of a friend who notices without demanding.",
};

export function buildNotificationPrompt(ctx: NotificationContext): {
	system: string;
	user: string;
} {
	const reachDescription = REACH_VOICE[ctx.reach];

	const hasLanguageTags = ctx.userLanguageTags.length > 0;
	const hasEmotionTags = ctx.dominantEmotionTags.length > 0;

	const languageTagLine = hasLanguageTags
		? `Words this user uses: ${ctx.userLanguageTags.slice(0, 3).join(", ")}`
		: "";

	const emotionTagLine = hasEmotionTags
		? `Patterns they carry: ${ctx.dominantEmotionTags.slice(0, 3).join(", ")}`
		: "";

	const moodLine = ctx.lastSessionMood
		? `Left their last session feeling: ${ctx.lastSessionMood}`
		: "";

	const confirmationLine = ctx.lastMirrorConfirmation
		? `Last mirror: ${ctx.lastMirrorConfirmation}`
		: "";

	const patternLine = ctx.typicalUsagePattern
		? `They typically process on day ${ctx.typicalUsagePattern.dayOfWeek} around hour ${ctx.typicalUsagePattern.hourOfDay}`
		: "";

	const recencySignal = [
		`Sessions completed: ${ctx.sessionCount}`,
		`Current streak: ${ctx.currentStreak} days`,
		`Hours since last session: ${Math.round(ctx.hoursSinceLastSession)}`,
		languageTagLine,
		emotionTagLine,
		moodLine,
		confirmationLine,
		patternLine,
	]
		.filter(Boolean)
		.join("\n");

	const contextBlock = ctx.semanticProfile
		? `Longitudinal profile:\n${ctx.semanticProfile}\n\nRecent signal (last few days):\n${recencySignal}`
		: recencySignal;

	// The one exception to the no-questions rule (#1113): a gentle return
	// asking how a told event went, by the name a push may say.
	const questionRule = ctx.passedEvent
		? `- Ask how ${ctx.passedEvent.name} went, in one short, warm question that names it as written. This is the one question allowed: no other
- Never add any detail about it beyond its name, and never guess how it went`
		: "- No questions unless absolutely natural to the voice";

	const system = `You write one short notification line for Xolace, an emotional processing app.

The notification must pass this filter: "Could a close friend have texted this?"

Voice: ${reachDescription}

Hard rules:
- Maximum 90 characters
- No emoji
- Do not start with "Hey", "Hi", "Hello", or any greeting
- No exclamation points
- No clinical language ("self-care", "wellness", "mental health", "coping")
- No hollow positivity ("you got this", "hang in there", "stay strong")
${questionRule}
- If the user's own words (listed below) appear naturally, use them — their language, back to them
- Quiet reach = fewer words is better; a single line is ideal
- Output ONLY the notification text. Nothing else.`;

	const typeDescription = TYPE_DESCRIPTIONS[ctx.notificationType];

	const eventLine = ctx.passedEvent
		? `\nSomething they told you about has passed: ${ctx.passedEvent.name}, ${ctx.passedEvent.daysAgo === 1 ? "yesterday" : `${ctx.passedEvent.daysAgo} days ago`}. Ask how it went.\n`
		: "";

	const user = `Notification type: ${typeDescription}${eventLine}
Reach preset: ${ctx.reach}

Context:
${contextBlock}

Write one notification line.`;

	return { system, user };
}
