import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalQuery, type QueryCtx } from "../_generated/server";
import { primaryEmailOf } from "../integrations/clerk";
import { clerkUserIdOf } from "../jobs/clerkUserDeletion";
import { adminAction, adminMutation, adminQuery } from "../lib/adminAuth";
import schema from "../schema";

const FIRST_LINE_MAX = 120;

const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const feedbackFields = schema.tables.product_feedback.validator.fields;
const kindValidator = feedbackFields.kind;

const statusValidator = v.union(v.literal("new"), v.literal("resolved"));

const contextValidator = feedbackFields.context;

const itemValidator = v.object({
	_id: v.id("product_feedback"),
	context: contextValidator,
	conversationId: v.optional(v.id("xolacer_conversations")),
	createdAt: v.number(),
	kind: kindValidator,
	mayContact: v.boolean(),
	messageId: v.optional(v.string()),
	profileId: v.optional(v.id("emotional_profiles")),
	reopenedAt: v.optional(v.number()),
	reopenedBy: v.optional(v.string()),
	resolvedAt: v.optional(v.number()),
	resolvedBy: v.optional(v.string()),
	status: statusValidator,
	subjectProfileId: v.optional(v.id("emotional_profiles")),
	text: v.string(),
});

const itemOf = (row: Doc<"product_feedback">) => ({
	_id: row._id,
	context: row.context,
	...(row.conversationId !== undefined && {
		conversationId: row.conversationId,
	}),
	createdAt: row.createdAt,
	kind: row.kind,
	mayContact: row.mayContact === true,
	...(row.messageId !== undefined && { messageId: row.messageId }),
	...(row.emotionalProfileId !== undefined && {
		profileId: row.emotionalProfileId,
	}),
	...(row.reopenedAt !== undefined && { reopenedAt: row.reopenedAt }),
	...(row.reopenedBy !== undefined && { reopenedBy: row.reopenedBy }),
	...(row.resolvedAt !== undefined && { resolvedAt: row.resolvedAt }),
	...(row.resolvedBy !== undefined && { resolvedBy: row.resolvedBy }),
	status: row.status ?? "new",
	...(row.subjectProfileId !== undefined && {
		subjectProfileId: row.subjectProfileId,
	}),
	text: row.text,
});

/**
 * One item, all of its text and context, or null when there's none. Takes
 * the id as a string, straight from the admin URL, so a mistyped one reads
 * as not found instead of failing validation.
 */
export const get = adminQuery({
	args: { feedbackId: v.string() },
	handler: async (ctx, args) => {
		const feedbackId = ctx.db.normalizeId("product_feedback", args.feedbackId);
		const row =
			feedbackId && (await ctx.db.get("product_feedback", feedbackId));
		return row ? itemOf(row) : null;
	},
	returns: v.union(v.null(), itemValidator),
});

const rowValidator = v.object({
	_id: v.id("product_feedback"),
	appVersion: v.string(),
	createdAt: v.number(),
	firstLine: v.string(),
	kind: kindValidator,
	platform: v.string(),
	route: v.string(),
	status: statusValidator,
});

function firstLineOf(text: string): string {
	const line = text.trim().split("\n", 1)[0]?.trim() ?? "";
	return line.length > FIRST_LINE_MAX
		? `${line.slice(0, FIRST_LINE_MAX - 1)}…`
		: line;
}

const rowOf = (row: Doc<"product_feedback">) => ({
	_id: row._id,
	appVersion: row.context.appVersion,
	createdAt: row.createdAt,
	firstLine: firstLineOf(row.text),
	kind: row.kind,
	platform: row.context.platform,
	route: row.context.route,
	status: row.status ?? "new",
});

type Kind = Doc<"product_feedback">["kind"];
type StoredStatus = Doc<"product_feedback">["status"];
type Status = typeof statusValidator.type;

const storedStatuses = (status: Status | undefined): StoredStatus[] => {
	if (status === "resolved") {
		return ["resolved"];
	}
	return status === "new" ? [undefined, "new"] : [undefined, "new", "resolved"];
};

function feedbackStream(
	ctx: QueryCtx,
	kind: Kind | undefined,
	status: Status | undefined
) {
	const db = stream(ctx.db, schema);
	const streams = storedStatuses(status).map((stored) =>
		kind === undefined
			? db
					.query("product_feedback")
					.withIndex("by_status_and_created", (q) => q.eq("status", stored))
					.order("desc")
			: db
					.query("product_feedback")
					.withIndex("by_kind_and_status_and_created", (q) =>
						q.eq("kind", kind).eq("status", stored)
					)
					.order("desc")
	);
	return mergedStream(streams, ["createdAt"]);
}

/**
 * Product feedback, newest first, a page at a time, filtered by kind and by
 * status. "New" includes rows which have no status.
 */
export const list = adminQuery({
	args: {
		kind: v.optional(kindValidator),
		paginationOpts: paginationOptsValidator,
		status: v.optional(statusValidator),
	},
	handler: async (ctx, { kind, paginationOpts, status }) => {
		const result = await feedbackStream(ctx, kind, status).paginate(
			paginationOpts
		);
		return { ...result, page: result.page.map(rowOf) };
	},
	returns: paginationResultValidator(rowValidator),
});

/**
 * Resolves an item, or reopens it (back to "new"), recording which admin
 * and when. Setting the status it already has changes nothing and answers
 * `changed: false`, so a double click is harmless. A reopen keeps the last
 * resolution's who and when.
 */
export const setStatus = adminMutation({
	args: { feedbackId: v.id("product_feedback"), status: statusValidator },
	handler: async (ctx, { feedbackId, status }) => {
		const row = await ctx.db.get("product_feedback", feedbackId);
		if (!row) {
			throw invalid("No feedback with that id");
		}
		if ((row.status ?? "new") === status) {
			return { changed: false };
		}
		const at = Date.now();
		const by = ctx.identity.subject;
		await ctx.db.patch(
			"product_feedback",
			feedbackId,
			status === "resolved"
				? { resolvedAt: at, resolvedBy: by, status }
				: { reopenedAt: at, reopenedBy: by, status }
		);
		return { changed: true };
	},
	returns: v.object({ changed: v.boolean() }),
});

export const contactTarget = internalQuery({
	args: { feedbackId: v.id("product_feedback") },
	handler: async (ctx, { feedbackId }) => {
		const row = await ctx.db.get("product_feedback", feedbackId);
		if (!row) {
			return { status: "not_found" as const };
		}
		if (row.mayContact !== true) {
			return { status: "no_consent" as const };
		}
		const profileId = row.emotionalProfileId;
		const user =
			profileId &&
			(await ctx.db
				.query("users")
				.withIndex("by_emotional_profile", (q) =>
					q.eq("emotionalProfileId", profileId)
				)
				.first());
		const clerkUserId = user ? clerkUserIdOf(user.tokenIdentifier) : null;
		return clerkUserId
			? { clerkUserId, status: "ask" as const }
			: { status: "no_sender" as const };
	},
	returns: v.union(
		v.object({ status: v.literal("not_found") }),
		v.object({ status: v.literal("no_consent") }),
		v.object({ status: v.literal("no_sender") }),
		v.object({ clerkUserId: v.string(), status: v.literal("ask") })
	),
});

const contactEmailValidator = v.union(
	v.object({ address: v.string(), status: v.literal("found") }),
	v.object({ status: v.literal("missing") }),
	v.object({ status: v.literal("failed") }),
	v.object({ status: v.literal("not_found") }),
	v.object({ status: v.literal("no_consent") }),
	v.object({ status: v.literal("no_sender") })
);

/**
 * The sender's account email, read from Clerk now and never stored, only
 * when they said yes to "May we email you about this?". Otherwise why
 * there's none: no consent, no sender (account deleted), no such item, no
 * verified address (`missing`), or Clerk failed.
 */
export const contactEmail = adminAction({
	args: { feedbackId: v.id("product_feedback") },
	handler: async (
		ctx,
		{ feedbackId }
	): Promise<typeof contactEmailValidator.type> => {
		const target = await ctx.runQuery(
			internal.admin.productFeedback.contactTarget,
			{ feedbackId }
		);
		if (target.status !== "ask") {
			return target;
		}
		const email = await primaryEmailOf(target.clerkUserId);
		if (email.kind === "found") {
			return { address: email.address, status: "found" as const };
		}
		return { status: email.kind };
	},
	returns: contactEmailValidator,
});
