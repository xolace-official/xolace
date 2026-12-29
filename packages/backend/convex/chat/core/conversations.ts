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
 * The `limit` conversations of this person's with the latest items, latest first, but for those
 * to leave out. Reads every one they are in: the order is the conversation's, not the
 * membership's.
 */
export async function membershipsOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number,
	leaveOut: ReadonlySet<Id<"chat_conversations">>
): Promise<Membership[]> {
	const members = ctx.db
		.query("chat_members")
		.withIndex("by_profile_and_state", (q) =>
			q.eq("profileId", profileId).eq("state", "active")
		);
	const memberships: Membership[] = [];
	for await (const member of members) {
		if (leaveOut.has(member.conversationId)) {
			continue;
		}
		const conversation = await ctx.db.get(
			"chat_conversations",
			member.conversationId
		);
		if (conversation && canRead(member)) {
			memberships.push({ conversation, member });
		}
	}
	return memberships
		.sort((a, b) => b.conversation.lastItemAt - a.conversation.lastItemAt)
		.slice(0, limit);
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
