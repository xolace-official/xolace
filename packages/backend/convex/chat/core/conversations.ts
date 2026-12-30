import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

type Conversation = Doc<"chat_conversations">;
type Member = Doc<"chat_members">;

/** A conversation as one of its members sees it. */
export interface Membership {
	conversation: Conversation;
	member: Member;
}

/**
 * What reading a conversation takes. Announcements have no members, so whoever reads them has only
 * this: what asks for a `Membership` can't be handed one.
 */
export interface Reading {
	conversation: Conversation;
	member: Pick<Member, "joinedAtSeq" | "profileId">;
}

export type NewMember = Pick<Member, "nameShown" | "profileId" | "role"> &
	Partial<Pick<Member, "access">> &
	Pick<Doc<"chat_states">, "archivedAt">;

/**
 * An open conversation, with a member row and a state row for each person. `since`: how one
 * stands that began before the core did.
 */
export async function createConversation(
	ctx: MutationCtx,
	args: Pick<Conversation, "kind" | "postingPolicy"> & {
		members: NewMember[];
		now: number;
		since?: Pick<Conversation, "createdAt" | "lastItemAt" | "status">;
	}
): Promise<Id<"chat_conversations">> {
	const conversationId = await ctx.db.insert("chat_conversations", {
		createdAt: args.now,
		kind: args.kind,
		lastItemAt: args.now,
		lastOrdinal: 0,
		lastSeq: 0,
		postingPolicy: args.postingPolicy,
		revision: 0,
		status: "open",
		...args.since,
	});
	const { lastItemAt = args.now } = args.since ?? {};
	for (const member of args.members) {
		const { access = "read_write", archivedAt, nameShown, profileId } = member;
		await ctx.db.insert("chat_members", {
			access,
			conversationId,
			joinedAtSeq: 1,
			nameShown,
			profileId,
			role: member.role,
			state: "active",
		});
		await ctx.db.insert("chat_states", {
			archivedAt,
			conversationId,
			lastItemAt: access === "none" ? undefined : lastItemAt,
			profileId,
			readOrdinal: 0,
			readSeq: 0,
		});
	}
	return conversationId;
}

const canRead = (member: Member | null): member is Member =>
	member?.state === "active" && member.access !== "none";

/** Whether anyone is left who can read it. */
export const hasReader = async (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> => (await membersOf(ctx, conversationId)).some(canRead);

/** The conversation id in a string from outside, such as a link; null when it is none. */
export const conversationIdIn = (ctx: QueryCtx, text: string) =>
	ctx.db.normalizeId("chat_conversations", text);

/** The same for an item's id. */
export const itemIdIn = (ctx: QueryCtx, text: string) =>
	ctx.db.normalizeId("chat_items", text);

/** Null for a conversation that isn't there and for one that isn't theirs alike. */
export async function membershipOf(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	profileId: Id<"emotional_profiles">
): Promise<Membership | null> {
	const member = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	return conversation && canRead(member) ? { conversation, member } : null;
}

/**
 * The states that don't say where the conversation stands in their person's own list: its
 * `lastItemAt` for a member who can read it, and nothing for one who can't.
 */
async function misplacedIn(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Pick<Doc<"chat_states">, "_id" | "lastItemAt">[]> {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	const misplaced: Pick<Doc<"chat_states">, "_id" | "lastItemAt">[] = [];
	for (const member of await membersOf(ctx, conversationId)) {
		const state = await ctx.db
			.query("chat_states")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", member.profileId)
			)
			.unique();
		const lastItemAt = canRead(member) ? conversation?.lastItemAt : undefined;
		if (state && state.lastItemAt !== lastItemAt) {
			misplaced.push({ _id: state._id, lastItemAt });
		}
	}
	return misplaced;
}

/** Whether `placeInLists` would change anything. */
export const isMisplaced = async (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> => (await misplacedIn(ctx, conversationId)).length > 0;

/**
 * Puts the conversation where it now belongs in each member's own list, and takes it out of the
 * list of one who can't read it. Call it in the mutation that moves `lastItemAt`, or changes who
 * can read, once the rows say so. Called again, it changes nothing.
 */
export async function placeInLists(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<void> {
	for (const { _id, lastItemAt } of await misplacedIn(ctx, conversationId)) {
		await ctx.db.patch("chat_states", _id, { lastItemAt });
	}
}

/**
 * The `limit` conversations in this person's list with the latest items, latest first: those they
 * can read and haven't archived. Reads those and no more, off their own states (`placeInLists`).
 */
export async function membershipsOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number
): Promise<Membership[]> {
	const states = await ctx.db
		.query("chat_states")
		.withIndex("by_profile_archivedAt_and_lastItemAt", (q) =>
			q
				.eq("profileId", profileId)
				.eq("archivedAt", undefined)
				.gte("lastItemAt", 0)
		)
		.order("desc")
		.take(limit);
	const memberships: Membership[] = [];
	for (const { conversationId } of states) {
		const membership = await membershipOf(ctx, conversationId, profileId);
		if (membership) {
			memberships.push(membership);
		}
	}
	return memberships;
}

/** A conversation, if it is still there. */
export const conversationById = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Conversation | null> =>
	ctx.db.get("chat_conversations", conversationId);

/** Everyone in a conversation, those it was taken from too. */
export const membersOf = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Member[]> =>
	ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)
		.collect();

/** The other person in a one-to-one conversation. */
export async function counterpartOf(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<Member | null> {
	const pair = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversation._id)
		)
		.take(2);
	return pair.find((other) => other._id !== member._id) ?? null;
}
