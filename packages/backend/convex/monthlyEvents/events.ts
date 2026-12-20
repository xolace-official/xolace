import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";

export const MAX_EVENTS = 50;

export const appEventValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("monthlyEvents"),
	body: v.string(),
	ctaLabel: v.optional(v.string()),
	ctaRoute: v.optional(v.string()),
	endDate: v.string(),
	imageUrl: v.optional(v.string()),
	linkUrl: v.optional(v.string()),
	priority: v.number(),
	sessionPrompt: v.optional(v.string()),
	slug: v.string(),
	startDate: v.string(),
	title: v.string(),
	updatedAt: v.optional(v.number()),
});

export type AppEvent = Infer<typeof appEventValidator>;

/**
 * An event as `appEventValidator` describes it, field by field: a column
 * added to `monthlyEvents` later never reaches the strict validator (which
 * would throw for every shipped build) until it's added here on purpose.
 */
export async function toAppEvent(
	ctx: QueryCtx,
	event: Doc<"monthlyEvents">
): Promise<AppEvent> {
	const uploaded = event.imageStorageId
		? await ctx.storage.getUrl(event.imageStorageId)
		: null;
	return {
		_creationTime: event._creationTime,
		_id: event._id,
		body: event.body,
		// Unset optional fields come out `undefined`, which Convex drops.
		ctaLabel: event.ctaLabel,
		ctaRoute: event.ctaRoute,
		endDate: event.endDate,
		imageUrl: uploaded ?? event.imageUrl,
		linkUrl: event.linkUrl,
		priority: event.priority,
		sessionPrompt: event.sessionPrompt,
		slug: event.slug,
		startDate: event.startDate,
		title: event.title,
		updatedAt: event.updatedAt,
	};
}

export function recentEvents(ctx: QueryCtx): Promise<Doc<"monthlyEvents">[]> {
	return ctx.db
		.query("monthlyEvents")
		.withIndex("by_endDate")
		.order("desc")
		.take(MAX_EVENTS);
}

export const getActiveArgs = {};

export async function getActiveCore(ctx: QueryCtx): Promise<AppEvent[]> {
	await requireAuth(ctx);
	const events = await recentEvents(ctx);
	return await Promise.all(events.map((event) => toAppEvent(ctx, event)));
}

/**
 * Current and upcoming events (and the latest ended ones); the client picks
 * the one that's on in its own timezone.
 */
export const getActive = query({
	args: getActiveArgs,
	handler: getActiveCore,
	returns: v.array(appEventValidator),
});

export const seed = internalMutation({
	args: {
		slug: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const slug = args.slug ?? "mens-mental-health-month-2026-06";

		const existing = await ctx.db
			.query("monthlyEvents")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.unique();

		if (existing) {
			return { id: existing._id, skipped: true };
		}

		const today = new Date();
		const startDate = today.toLocaleDateString("en-CA");
		const endDate = new Date(
			today.getFullYear(),
			today.getMonth() + 1,
			0
		).toLocaleDateString("en-CA");

		const id = await ctx.db.insert("monthlyEvents", {
			body: "June holds space for something that often goes unspoken — the weight, the pressure, the quiet exhaustion of holding it all together. Whatever is here for you right now, it belongs here.",
			ctaLabel: "Find support",
			ctaRoute: "/(protected)/crisis-resources",
			endDate,
			priority: 1,
			sessionPrompt: "What has it been like for you lately?",
			slug,
			startDate,
			title: "Men's Mental Health Month",
		});

		return { id, skipped: false };
	},
	returns: v.object({ id: v.id("monthlyEvents"), skipped: v.boolean() }),
});

export const upsert = internalMutation({
	args: {
		body: v.string(),
		ctaLabel: v.optional(v.string()),
		ctaRoute: v.optional(v.string()),
		endDate: v.string(),
		imageUrl: v.optional(v.string()),
		linkUrl: v.optional(v.string()),
		priority: v.number(),
		sessionPrompt: v.optional(v.string()),
		slug: v.string(),
		startDate: v.string(),
		title: v.string(),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("monthlyEvents")
			.withIndex("by_slug", (q) => q.eq("slug", args.slug))
			.unique();
		if (existing) {
			await ctx.db.patch(existing._id, args);
			return { id: existing._id, updated: true };
		}
		return { id: await ctx.db.insert("monthlyEvents", args), updated: false };
	},
	returns: v.object({ id: v.id("monthlyEvents"), updated: v.boolean() }),
});
