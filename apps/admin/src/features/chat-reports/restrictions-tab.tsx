"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useState } from "react";
import { AskDialog, type Question } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import { EmptyState } from "@/features/flux/empty-state";
import { Reading } from "@/features/kits/queue/reading";
import { notDone } from "./outcomes";
import { PersonName } from "./person-name";
import { useFocusNext } from "./use-focus-next";
import { useSend } from "./use-send";

type Restriction = FunctionReturnType<
	typeof api.admin.chatSanctions.listRestrictions
>["page"][number];

const PAGE_SIZE = 25;
const ABOVE = "restrictions-now";

const ASK: Record<Restriction["kind"], Question> = {
	ban: {
		act: "Lift the ban",
		description:
			"They get chat back, and can read their old chats. Those stay ended. This is logged with your name.",
		title: "Lift this ban?",
	},
	restrict: {
		act: "Lift",
		description:
			"They can send messages again right away, and it no longer counts as a strike. Nobody is told. This is logged with your name.",
		title: "Lift this restriction?",
	},
};
const BANNED_TOO =
	"They're also banned from chat, so they still can't send messages. It no longer counts as a strike. Nobody is told. This is logged with your name.";
/** Of a deleted account, or on the new one of its owner: only these bans have an end (#1416). */
const ON_RECORD =
	"They can use chat again, on any account they have or make. Their old chats stay ended. The record of their sign-in is deleted. This is logged with your name.";
function questionOf({ isBannedToo, kind, until }: Restriction): Question {
	if (isBannedToo) {
		return { ...ASK[kind], description: BANNED_TOO };
	}
	return kind === "ban" && until !== undefined
		? { ...ASK.ban, description: ON_RECORD }
		: ASK[kind];
}
const LIFTED = {
	ban: "Ban lifted",
	restrict: "Restriction lifted",
} as const satisfies Record<Restriction["kind"], string>;

/** Everyone who is stopped now, with how to take it back (#1317). */
export function RestrictionsTab() {
	const { isAuthenticated } = useConvexAuth();
	// The same for all it loads, or a page read before couldn't be found again.
	const [openedAt] = useState(Date.now);
	const now = useMinuteNow();
	const { loadMore, results, status } = usePaginatedQuery(
		api.admin.chatSanctions.listRestrictions,
		isAuthenticated ? { now: openedAt } : "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	const running = results.filter(
		({ until }) => until === undefined || until > now
	);
	const [asked, setAsked] = useState<Restriction>();
	const [isAsking, setIsAsking] = useState(false);
	const { isSending, send, unanswered } = useSend(
		useMutation(api.admin.chatSanctions.lift),
		{
			onDone: ({ changed }) =>
				changed
					? { kind: "success", title: LIFTED[asked?.kind ?? "restrict"] }
					: { kind: "info", title: "This was lifted already" },
			onFail: (error) => notDone("Couldn't lift it", error),
		}
	);
	// Goes with its row, or closing it would take the keyboard back to a button that is gone.
	const listed = running.find(({ _id }) => _id === asked?._id);
	useFocusNext(listed !== undefined, ABOVE);
	if (status === "LoadingFirstPage") {
		return <Reading>Reading the restrictions…</Reading>;
	}

	return (
		<div className="flex flex-col items-start gap-4">
			<p className="text-ink-muted" id={ABOVE} tabIndex={-1}>
				Everyone who can't send messages, or is banned from chat, right now.
			</p>
			{running.length === 0 && status === "Exhausted" ? (
				<EmptyState pose="celebrate" title="Nobody is restricted" />
			) : (
				<ListTable
					empty="None"
					head={["Who", "What", "Until", "By", "Report", "Lift"]}
					rows={running.map((row) => ({
						cells: [
							<div className="min-w-32 max-w-56 whitespace-normal" key="who">
								{row.isReturn ? (
									"Came back on a new account"
								) : (
									<PersonName person={row.about} />
								)}
							</div>,
							row.kind === "ban" ? "Banned" : "Restricted",
							row.until === undefined ? "For good" : formatDateTime(row.until),
							row.by === "auto" ? (
								"Automatic"
							) : (
								<code key="by">{row.byClerkUserId}</code>
							),
							row.reportId ? (
								<Link
									className="text-ink underline underline-offset-4"
									href={`/chat-reports/${row.reportId}`}
									key="report"
								>
									Open the report
								</Link>
							) : null,
							<Button
								aria-label={`Lift for ${row.about.name ?? "this person"}`}
								disabled={
									isSending ||
									(unanswered && unanswered.restrictionId !== row._id)
								}
								focusableWhenDisabled
								key="lift"
								onClick={() => {
									setAsked(row);
									setIsAsking(true);
								}}
								size="sm"
								variant="outline"
							>
								Lift
							</Button>,
						],
						key: row._id,
					}))}
				/>
			)}
			{status === "CanLoadMore" || status === "LoadingMore" ? (
				<Button
					disabled={status === "LoadingMore"}
					focusableWhenDisabled
					onClick={() => loadMore(PAGE_SIZE)}
					variant="outline"
				>
					{status === "LoadingMore" ? <Spinner /> : null}
					Load more
				</Button>
			) : null}
			{listed ? (
				<AskDialog
					cancel="Cancel"
					onAct={() => send({ restrictionId: listed._id })}
					onOpenChange={setIsAsking}
					open={isAsking}
					question={questionOf(listed)}
				/>
			) : null}
		</div>
	);
}
