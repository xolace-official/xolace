import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { membersOf } from "../core/conversations";
import { messagesAround } from "../core/evidence";
import { heldText } from "../core/removedText";
import { textOf } from "../core/timeline";

/** The evidence snapshot (ADR 0016): the only part of a chat that staff can read. */

type Item = Doc<"chat_items">;
type Kept = Doc<"moderation_snapshots">["items"][number];

const BEFORE = 10;
const AFTER = 5;
/**
 * All its words together, in bytes: a document holds 1 MiB. The message reported is kept whole, at
 * up to 100,000. Of any other, and of each earlier version, this much of the start: every text of
 * 4,000 characters but one of mostly emoji. So what each last said always fits, and what is left
 * goes to the versions, the reported message's first.
 */
const MOST_BYTES = 800_000;
const MOST_BYTES_EACH = 16_000;
/** Versions of one message. More takes some doing: an edit is counted as a send is. */
const MOST_REVISIONS = 50;

const bytesOf = (character: string) => {
	const code = character.codePointAt(0) ?? 0;
	if (code < 0x80) {
		return 1;
	}
	if (code < 0x8_00) {
		return 2;
	}
	return code < 0x1_00_00 ? 3 : 4;
};

/** The start of a text, up to `most` bytes, never ending inside a code point. */
function startOf(text: string, most: number): { bytes: number; text: string } {
	let bytes = 0;
	let end = 0;
	for (const character of text) {
		const more = bytesOf(character);
		if (bytes + more > most) {
			break;
		}
		bytes += more;
		end += character.length;
	}
	return { bytes, text: text.slice(0, end) };
}

/** Hands out the room there is, and says when a text didn't fit. */
function roomFor() {
	let left = MOST_BYTES;
	return {
		isFull: () => left < MOST_BYTES_EACH,
		keep(text: string, most = MOST_BYTES_EACH) {
			const start = startOf(text, Math.min(most, left));
			left -= start.bytes;
			return {
				...(start.text !== text && { isCut: true }),
				text: start.text,
			};
		},
	};
}
type Room = ReturnType<typeof roomFor>;

const isRemoved = ({ deletedAt, hidden }: Item) =>
	deletedAt !== undefined || hidden !== undefined;

/** What it says, or last said. Null once that is no longer held. */
async function lastWords(
	ctx: MutationCtx,
	item: Item,
	now: number
): Promise<string | null> {
	if (!isRemoved(item)) {
		return textOf(item);
	}
	const { value } = await heldText(ctx, item._id, now).next();
	return value ? textOf(value) : null;
}

/** Whether a message can still be shown to staff. */
export const canBeShown = async (ctx: MutationCtx, item: Item, now: number) =>
	(await lastWords(ctx, item, now)) !== null;

async function earlierWords(
	ctx: MutationCtx,
	item: Item,
	{ now, room }: { now: number; room: Room }
): Promise<Pick<Kept, "isMissingRevisions" | "revisions">> {
	const revisions: Kept["revisions"] = [];
	// The newest held of one that was removed is what it last said.
	let skip = isRemoved(item) ? 1 : 0;
	for await (const { parts, reason, removedAt } of heldText(
		ctx,
		item._id,
		now
	)) {
		if (skip > 0) {
			skip -= 1;
			continue;
		}
		if (room.isFull() || revisions.length === MOST_REVISIONS) {
			return { isMissingRevisions: true, revisions };
		}
		revisions.push({ ...room.keep(textOf({ parts })), reason, removedAt });
	}
	return { revisions };
}

/** What a report's staff are to see: the chat around a message, or a page. */
export interface Evidence {
	anchor?: Item | null;
	/** The edit whose words it was about. */
	editId?: Id<"chat_edits">;
	now: number;
	page?: Doc<"moderation_snapshots">["page"];
}

/** Whether a report has evidence. */
export const isFrozen = async (
	ctx: MutationCtx,
	reportId: Id<"moderation_reports">
) =>
	(await ctx.db
		.query("moderation_snapshots")
		.withIndex("by_report_and_edit", (q) => q.eq("reportId", reportId))
		.first()) !== null;

/**
 * Keeps, for a report's staff, what everyone in the chat could see around this message: 10 before
 * it and 5 after, with what each said before. No message, in a chat where nobody has written, or
 * before there is one: of a Xolacer reported from their page, the page.
 */
export async function freeze(
	ctx: MutationCtx,
	{
		anchor,
		editId,
		now,
		page,
		report: { _id: reportId, itemId, subjectProfileId },
	}: Evidence & {
		report: Pick<
			Doc<"moderation_reports">,
			"_id" | "itemId" | "subjectProfileId"
		>;
	}
): Promise<void> {
	const around = anchor
		? await messagesAround(ctx, anchor, { after: AFTER, before: BEFORE })
		: [];
	const members = anchor ? await membersOf(ctx, anchor.conversationId) : [];
	// The nearest first, so that what doesn't fit is what matters least.
	const at = around.findIndex(({ _id }) => _id === anchor?._id);
	const byDistance = around
		.map((item, index) => ({ apart: Math.abs(index - at), item }))
		.sort((a, b) => a.apart - b.apart)
		.map(({ item }) => item);
	const room = roomFor();
	const words = new Map<Id<"chat_items">, Pick<Kept, "isCut" | "text">>();
	for (const item of byDistance) {
		const text = (await lastWords(ctx, item, now)) ?? "";
		words.set(
			item._id,
			room.keep(text, item === anchor ? MOST_BYTES : undefined)
		);
	}
	const items: Kept[] = [];
	for (const item of byDistance) {
		const by = members.find(
			({ profileId }) => profileId === item.authorProfileId
		);
		if (!by) {
			continue;
		}
		items.push({
			by: { name: by.nameShown, role: by.role },
			deletedAt: item.deletedAt,
			editedAt: item.editedAt,
			hiddenAt: item.hidden?.at,
			isReported: item._id === itemId,
			isSubject: by.profileId === subjectProfileId,
			sentAt: item.createdAt,
			seq: item.seq,
			text: "",
			...words.get(item._id),
			...(await earlierWords(ctx, item, { now, room })),
		});
	}
	await ctx.db.insert("moderation_snapshots", {
		editId,
		frozenAt: now,
		items: items.sort((a, b) => a.seq - b.seq),
		page,
		reportId,
	});
}
