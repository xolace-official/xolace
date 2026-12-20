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
		const { sessionCount } = profile;

		if (args.notificationType === "gentle_return" && passedEvent) {
			await askAboutEvent(ctx, args, context, passedEvent, reach);
			return;
		}

		const effectiveType: NotificationTemplateType = shouldSubstituteAffirmation(
			reach,
			args.notificationType
		)
			? "affirmation"
			: args.notificationType;

		const provenance = {
			reachUsed: reach,
			triggerReason: args.triggerReason,
			...(effectiveType === "affirmation" && { affirmation: true }),
		};
		const outreachOf = (body: string) => ({
			content: { body },
			dedupeKey: `${args.notificationType}:${args.emotionalProfileId}:${args.scheduledFor}`,
			emotionalProfileId: args.emotionalProfileId,
			intent: args.notificationType,
		});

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
	const { name } = event;
	if (name && context.profile.sessionCount < COLD_START_THRESHOLD) {
		({ body } = namedPassedEventContent(name));
		generatedBy = "template_cold_start";
	} else if (name) {
		const written = await writeLine(args, {
			...(await writerContext(ctx, args, context, "gentle_return", reach)),
			passedEvent: { daysAgo: event.daysAgo, name },
		});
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
		variants: { telegram: PASSED_EVENT_CONTENT },
	});
}

const patternContextUsed = (context: GenerationContext) =>
	context.userLanguageTags.length > 0 ||
	context.profile.dominantEmotionTags.length > 0;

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
