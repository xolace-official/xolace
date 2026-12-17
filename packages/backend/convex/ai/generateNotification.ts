import type { FunctionReturnType } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import { type ActionCtx, internalAction } from "../_generated/server";
import {
	type GentleReturnEvent,
	gentleReturnEventKey,
	namedPassedEventContent,
	PASSED_EVENT_CONTENT,
} from "../jobs/gentleReturnEvent";
import {
	type NotificationTemplateType,
	pickFallbackTemplate,
	pickTemplate,
	shouldSubstituteAffirmation,
} from "./prompts/notificationTemplates";
import {
	buildNotificationPrompt,
	type NotificationContext,
	type NotificationReach,
} from "./prompts/notificationWriter";
import {
	extractTextFromResponse,
	getAnthropicClient,
	NOTIFICATION_MODEL,
	thinkingOff,
} from "./providers/anthropic";

const COLD_START_THRESHOLD = 3;

/** The longest line the writer may return. */
const MAX_LINE = 120;

const generateArgs = v.object({
	emotionalProfileId: v.id("emotional_profiles"),
	notificationType: v.union(
		v.literal("gentle_return"),
		v.literal("pattern_nudge")
	),
	scheduledFor: v.number(),
	triggerReason: v.string(),
});
type GenerateArgs = Infer<typeof generateArgs>;

type GenerationContext = NonNullable<
	FunctionReturnType<typeof internal.notifications.loadGenerationContext>
>;

/**
 * Generate personalized notification copy via Haiku, or fall back to
 * curated templates for cold-start users (<3 sessions).
 *
 * A gentle return asks how a told event went when one passed lately and
 * nothing else asks (#1113, `askAboutEvent`).
 *
 * Designed to be scheduled by notificationTriggers mutations.
 */
export const generate = internalAction({
	args: generateArgs.fields,
	handler: async (ctx, args) => {
		const context = await ctx.runQuery(
			internal.notifications.loadGenerationContext,
			{
				askAboutEvent: args.notificationType === "gentle_return",
				emotionalProfileId: args.emotionalProfileId,
				now: Date.now(),
			}
		);

		if (!context) {
			return;
		}

		const { profile, preferences, passedEvent, recentNotificationContent } =
			context;

		const reach = preferences?.notifications?.reach ?? "warm";
		const sessionCount = profile.sessionCount;

		// A told event that passed: a gentle return asks how it went, and no
		// affirmation is swapped in for it.
		if (args.notificationType === "gentle_return" && passedEvent) {
			await askAboutEvent(ctx, args, context, passedEvent, reach);
			return;
		}

		// Reach-weighted: sometimes swap a re-engagement nudge for an affirmation
		// that doesn't reference the app at all. Breaks the gravitational pull of
		// every other template orbiting "come back".
		const effectiveType: NotificationTemplateType = shouldSubstituteAffirmation(
			reach,
			args.notificationType
		)
			? "affirmation"
			: args.notificationType;

		// The true intent goes to the layer (#764); an affirmation swapped in for
		// it is provenance, which push still reports as the old `affirmation`.
		const provenance = {
			reachUsed: reach,
			triggerReason: args.triggerReason,
			...(effectiveType === "affirmation" && { affirmation: true }),
		};
		const outreachOf = (body: string) => ({
			content: { body },
			// One per cron run: `scheduledFor` is the run's clock.
			dedupeKey: `${args.notificationType}:${args.emotionalProfileId}:${args.scheduledFor}`,
			emotionalProfileId: args.emotionalProfileId,
			intent: args.notificationType,
		});

		// Cold-start path: no personalization until we have enough sessions
		if (sessionCount < COLD_START_THRESHOLD) {
			const { content, generatedBy } = pickTemplate(
				reach,
				effectiveType,
				recentNotificationContent
			);

			await ctx.runMutation(internal.outreach.enqueue.enqueue, {
				...outreachOf(content),
				provenance: {
					...provenance,
					generatedBy,
					patternContextUsed: false,
				},
			});
			return;
		}

		// Personalized path: build context and call Haiku
		const notificationCtx = await writerContext(
			ctx,
			args,
			context,
			effectiveType,
			reach
		);
		const written = await writeLine(args, notificationCtx);
		const fallback = written
			? null
			: pickFallbackTemplate(reach, effectiveType, recentNotificationContent);

		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			...outreachOf(written ?? fallback?.content ?? ""),
			provenance: {
				...provenance,
				generatedBy: fallback?.generatedBy ?? "haiku_personalized",
				patternContextUsed: patternContextUsed(context),
			},
		});
	},
});

/**
 * A gentle return asking how a told event went (#1113). The push names it
 * only when it may (`name`): Haiku writes the question, past three sessions,
 * else a template. Unnamed, it asks about "the day you mentioned" and no
 * model sees the event. Telegram never names it. It stands down at delivery
 * once the event leaves reach, its days are over, or they came back (the
 * mirror or Talk asks there), and marks nothing: the mirror still asks.
 */
async function askAboutEvent(
	ctx: ActionCtx,
	args: GenerateArgs,
	context: GenerationContext,
	event: GentleReturnEvent,
	reach: NotificationReach
): Promise<void> {
	let body: string = PASSED_EVENT_CONTENT.body;
	let generatedBy:
		| "haiku_personalized"
		| "template_cold_start"
		| "template_fallback"
		| undefined;
	let patternUsed = false;
	const name = event.name;
	if (name && context.profile.sessionCount < COLD_START_THRESHOLD) {
		body = namedPassedEventContent(name).body;
		generatedBy = "template_cold_start";
	} else if (name) {
		const written = await writeLine(args, {
			...(await writerContext(ctx, args, context, "gentle_return", reach)),
			passedEvent: { daysAgo: event.daysAgo, name },
		});
		// It must ask how it went: a line that doesn't gives way to the template.
		body = written?.includes("?")
			? written
			: namedPassedEventContent(name).body;
		generatedBy = written?.includes("?")
			? "haiku_personalized"
			: "template_fallback";
		patternUsed = patternContextUsed(context);
	}

	await ctx.runMutation(internal.outreach.enqueue.enqueue, {
		content: { body },
		// One per cron run, and keyed by the event's chain and day: a later
		// run sees it asked (`eventToAskAbout`).
		dedupeKey: gentleReturnEventKey(event, args.scheduledFor),
		emotionalProfileId: args.emotionalProfileId,
		intent: "gentle_return",
		moment: {
			cameBackFrom: args.scheduledFor,
			itemId: event.itemId,
			kind: "memory_item",
			until: event.until,
		},
		provenance: {
			...(generatedBy && { generatedBy }),
			passedEvent: name ? "named" : "unnamed",
			patternContextUsed: patternUsed,
			reachUsed: reach,
			triggerReason: args.triggerReason,
		},
		// Telegram's history outlives the lock screen: never the name.
		variants: { telegram: PASSED_EVENT_CONTENT },
	});
}

const patternContextUsed = (context: GenerationContext) =>
	context.userLanguageTags.length > 0 ||
	context.profile.dominantEmotionTags.length > 0;

/** What the writer reads about them, through the memory gate. */
async function writerContext(
	ctx: ActionCtx,
	args: GenerateArgs,
	context: GenerationContext,
	notificationType: NotificationTemplateType,
	reach: NotificationReach
): Promise<NotificationContext> {
	const { profile, lastSession, userLanguageTags } = context;
	const hoursSinceLastSession = profile.lastSessionAt
		? (Date.now() - profile.lastSessionAt) / (1000 * 60 * 60)
		: 48;

	// Prefer the semantic profile's narrative (recurring themes, calibration,
	// trajectory) when it exists; the statistical tags below fold in beneath
	// it as a recency signal. Null pre-v1 (Reflection Agent writes v1 at 5
	// sessions / 7 active days) — same split as quotesDistiller.ts / context.ts.
	// Through the memory gate: null with personal memory off.
	const renderedProfile = (
		await ctx.runQuery(internal.memory.gate.readForTurn, {
			now: Date.now(),
			profileId: args.emotionalProfileId,
			reader: "notification",
		})
	).profile;

	return {
		currentStreak: profile.currentStreak,
		dominantEmotionTags: profile.dominantEmotionTags.slice(0, 3),
		hoursSinceLastSession,
		lastMirrorConfirmation:
			(lastSession?.confirmationState as
				| "confirmed"
				| "refined"
				| "gave_up"
				| "abandoned"
				| undefined) ?? null,
		lastSessionMood:
			(lastSession?.postSessionMood as
				| "lighter"
				| "same"
				| "heavier"
				| "unsure"
				| undefined) ?? null,
		notificationType,
		reach,
		semanticProfile: renderedProfile,
		sessionCount: profile.sessionCount,
		typicalUsagePattern: profile.typicalUsagePattern ?? null,
		userLanguageTags,
	};
}

/**
 * One line from Haiku, or null when the call fails or the line is empty or
 * too long: the caller falls back to a template.
 */
async function writeLine(
	args: GenerateArgs,
	notificationCtx: NotificationContext
): Promise<string | null> {
	try {
		const anthropic = getAnthropicClient();
		const prompt = buildNotificationPrompt(notificationCtx);

		const response = await anthropic.messages.create({
			max_tokens: 120,
			messages: [{ content: prompt.user, role: "user" }],
			model: NOTIFICATION_MODEL,
			system: prompt.system,
			thinking: thinkingOff(NOTIFICATION_MODEL),
		});

		const raw = extractTextFromResponse(response).trim();

		// Validate: must be non-empty and within length limit
		if (raw && raw.length <= MAX_LINE) {
			return raw;
		}
		console.warn(
			"[generateNotification] AI response invalid; using template fallback",
			{
				effectiveType: notificationCtx.notificationType,
				rawLength: raw.length,
				reach: notificationCtx.reach,
				requestId: response._request_id,
			}
		);
		return null;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		// The SDK's API errors carry an HTTP status; anything else reads undefined.
		const status = (err as { status?: unknown } | null | undefined)?.status;
		console.error(
			"[generateNotification] Anthropic call failed; using template fallback",
			{
				message,
				...(status !== undefined && { status }),
				emotionalProfileId: args.emotionalProfileId,
				name: err instanceof Error ? err.name : undefined,
				stack: err instanceof Error ? err.stack : undefined,
			}
		);
		return null;
	}
}
