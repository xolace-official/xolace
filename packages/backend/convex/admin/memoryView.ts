import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adminMutation } from "../lib/adminAuth";
import { entryTypeValidator } from "../lib/validators";
import { type AdminItem, adminMemory, memoryAccess } from "../memory/gate";
import {
	memoryItemOriginValidator,
	memoryItemSourceValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "../memory/itemValidators";
import { profileSectionValidator } from "../memory/profileValidators";
import { asFollowUp, followUpValidator } from "./memoryFollowUps";
import { userByClerkId } from "./userLookup";

/**
 * The admin's read-only look at one user's memory (#1085), to debug a bad
 * recall report without querying tables. A mutation only so every look
 * writes its audit row; it never changes their memory. Reads through the
 * memory gate's admin reader (`adminMemory`): older versions and declined
 * items show, marked as no reader holding them, but nothing forgotten (its
 * undo window included), nothing from a crisis session and nothing with
 * personal memory off. Sources are session ids, dates and kinds, never a
 * session's words; an item's own quote is part of the item and shows. Its
 * follow-ups (#1114) say why a tool rose or faded: each one's anchor and
 * answer beside the outcome event it recorded (`memoryFollowUps.ts`).
 *
 * `adminMemory` is the one named exception to what a reader holds, and
 * refuses any reader but `admin`. Items come as `keptItem` gives them (a
 * Talk at elevated's people and events without their quote), each marked
 * whether readers hold it (`itemInReach`). Every look writes one
 * `memory_viewed` audit row, follow-ups or none.
 */

const itemValidator = v.object({
	createdAt: v.number(),
	expiresAt: v.optional(v.number()),
	id: v.id("memory_items"),
	importance: v.number(),
	/** Whether a reader holds it now: the newest version, not declined or expired. */
	inReach: v.boolean(),
	lastSeenAt: v.number(),
	latest: v.boolean(),
	/** `stated` by them or `inferred` (a guess). */
	origin: memoryItemOriginValidator,
	/** Their words it rests on, when they said it. */
	quote: v.optional(v.string()),
	sessionId: v.optional(v.id("sessions")),
	sightings: v.number(),
	source: memoryItemSourceValidator,
	status: memoryItemStatusValidator,
	text: v.string(),
	tool: v.optional(memoryItemToolValidator),
	type: memoryItemTypeValidator,
	version: v.number(),
});
type ItemEntry = Infer<typeof itemValidator>;

const sessionValidator = v.object({
	createdAt: v.number(),
	entryType: entryTypeValidator,
	id: v.id("sessions"),
});
type SessionEntry = Infer<typeof sessionValidator>;

const memoryViewValidator = v.object({
	/** Each item's version chain, newest version first; newest chains first. */
	chains: v.array(v.object({ versions: v.array(itemValidator) })),
	/**
	 * Their follow-ups, newest first, never an acute one or one about a
	 * crisis session (#1114).
	 */
	followUps: v.array(followUpValidator),
	/** They have more follow-ups than the view reads: the oldest are left out. */
	followUpsCapped: v.boolean(),
	/** More items were kept than the view reads: the oldest versions are left out. */
	itemsCapped: v.boolean(),
	personalMemory: v.boolean(),
	profile: v.union(
		v.null(),
		v.object({
			calibration: v.optional(v.string()),
			lines: v.array(
				v.object({
					at: v.number(),
					/** The memory items the line cites. */
					evidence: v.array(v.id("memory_items")),
					section: profileSectionValidator,
					/**
					 * Every cited item is in reach and citable, so readers may see
					 * it; the memory profile's token cap can still trim it.
					 */
					shown: v.boolean(),
					summary: v.optional(v.boolean()),
					text: v.string(),
				})
			),
			updatedAt: v.number(),
			version: v.number(),
			writerVersion: v.string(),
		})
	),
	/**
	 * The sessions items, emotional signatures and follow-ups rest on: ids,
	 * dates and kinds only.
	 */
	sessions: v.array(sessionValidator),
	/** Emotional signatures with the sessions they cite. */
	signatures: v.array(
		v.object({
			sessionIds: v.array(v.id("sessions")),
			/** Readers see it: Xolace Plus, and among the newest they read. */
			shown: v.boolean(),
			text: v.string(),
			writtenAt: v.number(),
		})
	),
});

const asEntry = ({ inReach, item }: AdminItem): ItemEntry => ({
	createdAt: item.createdAt,
	id: item._id,
	importance: item.importance,
	inReach,
	lastSeenAt: item.lastSeenAt,
	latest: item.latest,
	origin: item.origin,
	sightings: item.sightings,
	source: item.source,
	status: item.status,
	text: item.text,
	type: item.type,
	version: item.version,
	...(item.expiresAt !== undefined && { expiresAt: item.expiresAt }),
	...(item.quote !== undefined && { quote: item.quote }),
	...(item.sessionId !== undefined && { sessionId: item.sessionId }),
	...(item.tool !== undefined && { tool: item.tool }),
});

/** Items grouped by chain, newest version first; chains by their newest. */
function chainsOf(items: AdminItem[]): { versions: ItemEntry[] }[] {
	const chains = new Map<Id<"memory_items">, ItemEntry[]>();
	for (const entry of items) {
		const root = entry.item.chainId ?? entry.item._id;
		chains.set(root, [...(chains.get(root) ?? []), asEntry(entry)]);
	}
	const newest = (versions: ItemEntry[]) =>
		Math.max(...versions.map((e) => e.createdAt));
	return [...chains.values()]
		.map((versions) => versions.sort((a, b) => b.version - a.version))
		.sort((a, b) => newest(b) - newest(a))
		.map((versions) => ({ versions }));
}

/** The sessions these rest on, by id, date and kind: never their words. */
async function sessionsBehind(
	ctx: MutationCtx,
	ids: Id<"sessions">[]
): Promise<SessionEntry[]> {
	const sessions: SessionEntry[] = [];
	for (const id of new Set(ids)) {
		const session: Doc<"sessions"> | null = await ctx.db.get("sessions", id);
		if (session) {
			sessions.push({
				createdAt: session.createdAt,
				entryType: session.entryType,
				id,
			});
		}
	}
	return sessions.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Look at one user's memory, by Clerk user id. Writes an audit row (which
 * admin, whose memory, when) on every call, a look at a user who doesn't
 * exist included; returns null for that user.
 */
export const viewUserMemory = adminMutation({
	args: { clerkUserId: v.string() },
	handler: async (ctx, { clerkUserId }) => {
		await ctx.db.insert("admin_audit_log", {
			action: "memory_viewed",
			adminClerkUserId: ctx.identity.subject,
			at: Date.now(),
			targetClerkUserId: clerkUserId,
		});

		const user = await userByClerkId(ctx, ctx.identity.issuer, clerkUserId);
		const profile =
			user && (await ctx.db.get("emotional_profiles", user.emotionalProfileId));
		if (!profile) {
			return null;
		}

		const access = await memoryAccess(ctx, profile._id, "admin");
		const memory = await adminMemory(ctx, access);
		const row = memory.profile?.row;
		return {
			chains: chainsOf(memory.items),
			followUps: memory.followUps.map(asFollowUp),
			followUpsCapped: memory.followUpsCapped,
			itemsCapped: memory.itemsCapped,
			personalMemory: access.personalMemory,
			profile: row
				? {
						lines: (memory.profile?.lines ?? []).map(({ line, shown }) => ({
							at: line.at,
							evidence: line.itemIds,
							section: line.section,
							shown,
							text: line.text,
							...(line.summary !== undefined && { summary: line.summary }),
						})),
						updatedAt: row.updatedAt,
						version: row.version,
						writerVersion: row.writerVersion,
						...(row.calibration !== undefined && {
							calibration: row.calibration,
						}),
					}
				: null,
			sessions: await sessionsBehind(ctx, [
				...memory.items.flatMap(({ item }) =>
					item.sessionId ? [item.sessionId] : []
				),
				...memory.signatures.flatMap((s) => s.signature.citedSessionIds),
				...memory.followUps.map((f) => f.card.sessionId),
			]),
			signatures: memory.signatures.map(({ shown, signature }) => ({
				sessionIds: signature.citedSessionIds,
				shown,
				text: signature.text,
				writtenAt: signature.writtenAt,
			})),
		};
	},
	returns: v.union(v.null(), memoryViewValidator),
});
