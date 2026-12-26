import { api } from "@xolace/backend/api";
import type { OptimisticLocalStore } from "convex/browser";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import type { InboxRow, LiveRow } from "../chat-model";

type Chat = Pick<
	FunctionArgs<typeof api.chat.states.archive>,
	"conversationId"
>;
const { reads, states } = api.chat;

/** `next`: the row as it is now. Null takes it out. */
function changeRow(
	local: OptimisticLocalStore,
	{ conversationId }: Chat,
	next: (row: InboxRow) => InboxRow | null
) {
	const changed = (rows: InboxRow[]) =>
		rows.flatMap((row) =>
			row.conversationId === conversationId ? (next(row) ?? []) : row
		);
	const inbox = local.getQuery(reads.inbox, {});
	if (inbox) {
		local.setQuery(reads.inbox, {}, changed(inbox));
	}
	for (const { args, value } of local.getAllQueries(reads.archived)) {
		if (value) {
			local.setQuery(reads.archived, args, {
				...value,
				page: changed(value.page),
			});
		}
	}
}

function changeState(
	local: OptimisticLocalStore,
	{ conversationId }: Chat,
	next: { archived?: boolean; mute?: InboxRow["mute"] }
) {
	const own = local.getQuery(states.get, { conversationId });
	if (own) {
		local.setQuery(states.get, { conversationId }, { ...own, ...next });
	}
}

/** Still in the inbox's answer, for the phone's copy, until the server's has it no more. */
const archiving = (row: InboxRow): LiveRow => ({ ...row, archiving: true });

/** Out of the list it is in. The server puts it in the other. */
const moved =
	(archived: boolean) => (local: OptimisticLocalStore, chat: Chat) => {
		changeRow(local, chat, archived ? archiving : () => null);
		changeState(local, chat, { archived });
		const count = local.getQuery(reads.archivedCount, {})?.count;
		if (count !== undefined) {
			const now = Math.max(0, count + (archived ? 1 : -1));
			local.setQuery(reads.archivedCount, {}, { count: now });
		}
	};
const archivedAtOnce = moved(true);
const unarchivedAtOnce = moved(false);

/** With no end yet: the server's clock says when. */
function mutedAtOnce(
	local: OptimisticLocalStore,
	{
		conversationId,
		duration,
	}: Pick<
		FunctionArgs<typeof api.chat.states.mute>,
		"conversationId" | "duration"
	>
) {
	const mute = duration === null ? undefined : {};
	changeRow(local, { conversationId }, (row) => ({ ...row, mute }));
	changeState(local, { conversationId }, { mute });
}

/**
 * Archives and mutes a chat. Its row shows it from the tap, until the server answers and says how
 * it is. Convex takes it back if the server refuses.
 */
export function useStates() {
	const archive = useMutation(states.archive).withOptimisticUpdate(
		archivedAtOnce
	);
	const unarchive = useMutation(states.unarchive).withOptimisticUpdate(
		unarchivedAtOnce
	);
	const mute = useMutation(states.mute).withOptimisticUpdate(mutedAtOnce);
	return { archive, mute, unarchive };
}
