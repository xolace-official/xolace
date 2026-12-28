import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalAction,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { isArchivedFor, isBlocked } from "../lib/conversationGating";
import { membersOf } from "../xolacers/start";
import { blockedBetween, hasBlocked } from "./core/blocks";
import { catchUp } from "./core/catchUp";
import { createConversation } from "./core/conversations";
import { chatLive } from "./live";

/**
 * Carries the Xolacer chats that began on Stream over to the core (`docs/plan/chat-v1.md` §9.1).
 * A person runs it, never an agent: `docs/setup/chat-carry-over.md`. It runs beside old builds
 * that accept, rest, block and archive, so each chat is made as its row stands in that
 * transaction. From then on every old function moves the two together (`xolacers/moves.ts`), but
 * for talk on Stream and archiving, which running it again just before the switch brings over.
 * Nobody is told: it writes no item, push, unread or analytics event.
 */

type Row = Doc<"xolacer_conversations">;

const PAGE = 200;

/** Any of these says a Xolacer said yes once: rows from before a field was written lack it. */
const wasAccepted = ({ acceptedAt, status, streamChannelId }: Row) =>
	acceptedAt !== undefined ||
	streamChannelId !== undefined ||
	status === "open" ||
	status === "resting";

/**
 * Why a row gets no conversation: nobody said yes yet, and the accept makes it; or one of the two
 * has no account left, and the row is on its way out with it.
 */
async function leftOut(
	ctx: QueryCtx,
	row: Row
): Promise<"neverAccepted" | "personGone" | null> {
	if (!wasAccepted(row)) {
		return "neverAccepted";
	}
	const seeker = await ctx.db.get("emotional_profiles", row.userProfileId);
	const xolacer = await ctx.db.get("emotional_profiles", row.xolacerProfileId);
	return seeker && xolacer ? null : "personGone";
}

/**
 * A request waiting in a chat they already have leaves that chat as it was, until it is answered
 * (`closeWaiting`): resting, when the row still says why it rested, or else ended.
 */
function statusOf({ restingReason, status }: Row) {
	if (status === "requested") {
		return restingReason ? "resting" : "closed";
	}
	return status;
}

const lastTalkedAt = ({ _creationTime, acceptedAt, lastMessageAt }: Row) =>
	Math.max(acceptedAt ?? _creationTime, lastMessageAt ?? 0);

/**
 * Who a block takes the chat from: the Xolacer, when the seeker made it (`xolacers/moves.ts`).
 * With nobody on record it is hidden from both, as the old list did: it holds nothing to read.
 */
async function lostToBlock(ctx: QueryCtx, row: Row) {
	if (!isBlocked(row.closedReason)) {
		return { seeker: false, xolacer: false };
	}
	const { userProfileId: seeker, xolacerProfileId: xolacer } = row;
	const isUnrecorded = !(await blockedBetween(ctx, seeker, xolacer));
	return {
		seeker: isUnrecorded,
		xolacer: isUnrecorded || (await hasBlocked(ctx, seeker, xolacer)),
	};
}

/**
 * The two people, with what the row knows of each one's own list. Who deleted it from theirs, or
 * lost it to a block, has no access, and so no place for it in their archive (`takeAccess`).
 */
async function membersNow(ctx: QueryCtx, row: Row) {
	const [seeker, xolacer] = await membersOf(ctx, row);
	const lost = await lostToBlock(ctx, row);
	const listed = (gone: boolean | undefined, archivedAt?: number) =>
		gone
			? { access: "none" as const, archivedAt: undefined }
			: { access: "read_write" as const, archivedAt };
	return [
		{
			...seeker,
			...listed(
				lost.seeker || row.deletedByUser,
				isArchivedFor(row, "user") ? row.archivedByUserAt : undefined
			),
		},
		{
			...xolacer,
			...listed(
				lost.xolacer || row.deletedByXolacer,
				isArchivedFor(row, "xolacer") ? row.archivedByXolacerAt : undefined
			),
		},
	];
}

/** One row, in one transaction. Done again, it writes nothing that hasn't changed since. */
export async function carryOver(ctx: MutationCtx, row: Row): Promise<void> {
	if (await leftOut(ctx, row)) {
		return;
	}
	const members = await membersNow(ctx, row);
	const lastItemAt = lastTalkedAt(row);
	if (row.conversationId) {
		await catchUp(ctx, row.conversationId, {
			lastItemAt,
			members: chatLive() ? [] : members,
		});
		return;
	}
	const conversationId = await createConversation(ctx, {
		kind: "xolacer_chat",
		members,
		now: Date.now(),
		postingPolicy: "members",
		since: {
			createdAt: row.acceptedAt ?? row._creationTime,
			lastItemAt,
			status: statusOf(row),
		},
	});
	await ctx.db.patch("xolacer_conversations", row._id, { conversationId });
}

const countsValidator = v.object({
	carriedOver: v.number(),
	/** Accepted, and without a conversation: none once the migration has run. */
	leftToDo: v.number(),
	skippedNeverAccepted: v.number(),
	skippedPersonGone: v.number(),
});

const noneYet = () => ({
	carriedOver: 0,
	leftToDo: 0,
	skippedNeverAccepted: 0,
	skippedPersonGone: 0,
});

export const countPage = internalQuery({
	args: { cursor: v.union(v.null(), v.string()) },
	handler: async (ctx, { cursor }) => {
		const { continueCursor, isDone, page } = await ctx.db
			.query("xolacer_conversations")
			.paginate({ cursor, numItems: PAGE });
		const counts = noneYet();
		for (const row of page) {
			const why = await leftOut(ctx, row);
			if (row.conversationId) {
				counts.carriedOver += 1;
			} else if (why === "neverAccepted") {
				counts.skippedNeverAccepted += 1;
			} else if (why === "personGone") {
				counts.skippedPersonGone += 1;
			} else {
				counts.leftToDo += 1;
			}
		}
		return { counts, cursor: isDone ? null : continueCursor };
	},
	returns: v.object({
		counts: countsValidator,
		cursor: v.union(v.null(), v.string()),
	}),
});

/**
 * Counts every chat, and writes nothing: what a run would do, and afterwards whether it did.
 * Instead of the migration's own `dryRun`, which prints whole rows.
 */
export const check = internalAction({
	args: {},
	handler: async (ctx) => {
		const total = noneYet();
		const add = (counts: typeof total) => {
			for (const key of Object.keys(total) as (keyof typeof total)[]) {
				total[key] += counts[key];
			}
		};
		let next: string | null = null;
		do {
			const page: { counts: typeof total; cursor: string | null } =
				await ctx.runQuery(internal.chat.backfill.countPage, { cursor: next });
			add(page.counts);
			next = page.cursor;
		} while (next !== null);
		return { ...total, chatLive: chatLive() };
	},
	returns: countsValidator.extend({ chatLive: v.boolean() }),
});
