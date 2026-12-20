import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { COMPANION_FALLBACK_NAME, nameQuestion } from "../ai/prompts/companion";
import { seededDisplayName, validateDisplayName } from "../lib/displayName";
import { resolveVoiceId, VOICE_CATALOG } from "../lib/elevenLabsVoices";
import { validateSpaceName } from "../lib/spaceName";
import { TALK_FALLBACK_VOICE, TALK_SPEED } from "../lib/voices";

export const rename = internalMutation({
	args: { name: v.string(), sessionId: v.string(), talkKey: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (
			!session?.talkKey ||
			session.talkKey !== args.talkKey ||
			session.state !== "initiated"
		) {
			return { message: "This talk has ended.", ok: false as const };
		}
		const result = validateSpaceName(args.name);
		if (!result.ok) {
			return { message: result.message, ok: false as const };
		}
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", session.emotionalProfileId)
			)
			.unique();
		if (preferences) {
			await ctx.db.patch("preferences", preferences._id, {
				spaceName: result.trimmed,
			});
		}
		await ctx.db.patch("sessions", session._id, {
			companionName: result.trimmed,
		});
		return { name: result.trimmed, ok: true as const };
	},
	returns: v.union(
		v.object({ name: v.string(), ok: v.literal(true) }),
		v.object({ message: v.string(), ok: v.literal(false) })
	),
});

export const setPersonName = internalMutation({
	args: { name: v.string(), sessionId: v.string(), talkKey: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (
			!session?.talkKey ||
			session.talkKey !== args.talkKey ||
			session.state !== "initiated"
		) {
			return { message: "This talk has ended.", ok: false as const };
		}
		const result = validateDisplayName(args.name);
		if (!result.ok) {
			return { message: result.message, ok: false as const };
		}
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", session.emotionalProfileId)
			)
			.unique();
		if (preferences) {
			await ctx.db.patch("preferences", preferences._id, {
				preferredName: result.trimmed,
				talkNameAsked: true,
			});
		}
		await ctx.db.patch("sessions", session._id, {
			askPersonName: false,
			personName: result.trimmed,
		});
		return { name: result.trimmed, ok: true as const };
	},
	returns: v.union(
		v.object({ name: v.string(), ok: v.literal(true) }),
		v.object({ message: v.string(), ok: v.literal(false) })
	),
});

export async function markNameAsked(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
) {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	if (preferences && !preferences.talkNameAsked) {
		await ctx.db.patch("preferences", preferences._id, { talkNameAsked: true });
	}
}

export const slowDown = internalMutation({
	args: { sessionId: v.string(), talkKey: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (
			!session?.talkKey ||
			session.talkKey !== args.talkKey ||
			session.state !== "initiated"
		) {
			return { message: "This talk has ended.", ok: false as const };
		}
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", session.emotionalProfileId)
			)
			.unique();
		if (preferences) {
			await ctx.db.patch("preferences", preferences._id, {
				talkPace: "slower",
			});
		}
		await ctx.db.patch("sessions", session._id, { talkSlowed: true });
		return { ok: true as const };
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ message: v.string(), ok: v.literal(false) })
	),
});

export function talkGreeting(
	name: string,
	opening: { askName?: string; reopen?: boolean } = {}
) {
	if (opening.reopen) {
		return "I'm still here. What else is there?";
	}
	const hello = `Hey. I'm ${name}, part of Xolace.`;
	return opening.askName
		? `${hello} ${nameQuestion(opening.askName)}`
		: `${hello} What's on your mind?`;
}

const plain = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

export function nameQuestionSaid(
	lines: { role: "person" | "companion"; text: string }[],
	personName: string | undefined
) {
	if (!personName) {
		return false;
	}
	const question = plain(nameQuestion(personName));
	return lines.some(
		(l) => l.role === "companion" && plain(l.text).includes(question)
	);
}

export async function talkSetup(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	plus: boolean
) {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return {
		session: {
			askPersonName: !preferences?.talkNameAsked,
			companionName:
				preferences?.spaceName && validateSpaceName(preferences.spaceName).ok
					? preferences.spaceName
					: COMPANION_FALLBACK_NAME,
			personName:
				preferences?.preferredName ??
				preferences?.displayName ??
				seededDisplayName(profileId),
			talkDirectness: preferences?.talkDirectness,
		},
		speed: TALK_SPEED[preferences?.talkPace ?? "normal"],
		voiceId: resolveVoiceId(
			preferences?.talkVoice ?? (plus ? preferences?.voice : undefined),
			VOICE_CATALOG[TALK_FALLBACK_VOICE].elevenLabsId
		),
	};
}
