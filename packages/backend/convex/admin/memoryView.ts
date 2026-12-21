import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adminMutation } from "../lib/adminAuth";
import { entryTypeValidator } from "../lib/validators";
import { type AdminItem, adminMemory, memoryAccess } from "../memory/gate";
import {
	memoryItemOriginValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "../memory/itemValidators";
import { ownSourceOf } from "../memory/kitTools";
import { profileSectionValidator } from "../memory/profileValidators";
import { asFollowUp, followUpValidator } from "./memoryFollowUps";
import { userByClerkId } from "./userLookup";

/** Which kit, version or install a tool came from stays out: admin never shows who installed what. */
const adminSourceValidator = v.union(
	v.object({ kind: v.literal("session") }),
	v.object({ kind: v.literal("kit") }),
	v.object({ kind: v.literal("user") })
);

const itemValidator = v.object({
	createdAt: v.number(),
	expiresAt: v.optional(v.number()),
	id: v.id("memory_items"),
	importance: v.number(),
	inReach: v.boolean(),
	lastSeenAt: v.number(),
	latest: v.boolean(),
	origin: memoryItemOriginValidator,
	quote: v.optional(v.string()),
	sessionId: v.optional(v.id("sessions")),
	sightings: v.number(),
	source: adminSourceValidator,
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
	chains: v.array(v.object({ versions: v.array(itemValidator) })),
	followUps: v.array(followUpValidator),
	followUpsCapped: v.boolean(),
	itemsCapped: v.boolean(),
	personalMemory: v.boolean(),
	profile: v.union(
		v.null(),
		v.object({
			calibration: v.optional(v.string()),
			lines: v.array(
				v.object({
					at: v.number(),
					evidence: v.array(v.id("memory_items")),
					section: profileSectionValidator,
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
	sessions: v.array(sessionValidator),
	signatures: v.array(
		v.object({
			sessionIds: v.array(v.id("sessions")),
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
	source: ownSourceOf(item) ?? { kind: "kit" as const },
	status: item.status,
	text: item.text,
	type: item.type,
	version: item.version,
	...(item.expiresAt !== undefined && { expiresAt: item.expiresAt }),
	...(item.quote !== undefined && { quote: item.quote }),
	...(item.sessionId !== undefined && { sessionId: item.sessionId }),
	...(item.tool !== undefined && { tool: item.tool }),
});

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
				...memory.followUps.flatMap((f) =>
					f.card.sessionId ? [f.card.sessionId] : []
				),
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
