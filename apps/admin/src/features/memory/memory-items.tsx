import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";

import {
	notHeldReason,
	ORIGIN_LABEL,
	STATUS_LABEL,
	sourceLabel,
	TYPE_LABEL,
} from "./labels";
import { ReachBadge } from "./reach-badge";
import type { UserMemory } from "./types";

type Item = UserMemory["chains"][number]["versions"][number];

const HEAD = [
	"Item",
	"Type",
	"Source",
	"Told or guess",
	"Status",
	"Version",
	"Readers",
];

/**
 * Their memory items, each chain's versions together, newest first. An older
 * version, a declined or an expired item is kept but held by no reader.
 */
export function MemoryItems({
	chains,
	readAt,
}: {
	chains: UserMemory["chains"];
	/** When the look was taken: what "expired" is judged against. */
	readAt: number;
}) {
	const rows = chains.flatMap(({ versions }) =>
		versions.map((item) => ({ cells: cellsOf(item, readAt), key: item.id }))
	);
	return (
		<ListTable
			empty="Memory keeps no items for them."
			head={HEAD}
			rows={rows}
		/>
	);
}

function cellsOf(item: Item, readAt: number) {
	return [
		<div className={item.latest ? undefined : "pl-4 text-ink-muted"} key="text">
			<p>{item.text}</p>
			{item.quote ? (
				<p className="text-ink-muted text-sm">“{item.quote}”</p>
			) : null}
		</div>,
		TYPE_LABEL[item.type],
		<div key="source">
			<p>{sourceLabel(item.source)}</p>
			{item.sessionId ? (
				<p className="font-mono text-ink-muted text-xs">{item.sessionId}</p>
			) : null}
			<p className="text-ink-muted text-xs">{formatDateTime(item.createdAt)}</p>
		</div>,
		ORIGIN_LABEL[item.origin],
		STATUS_LABEL[item.status],
		<div key="version">
			<p>{`v${item.version}${item.latest ? "" : " (older)"}`}</p>
			{item.expiresAt === undefined ? null : (
				<p className="text-ink-muted text-xs">
					Expires {formatDateTime(item.expiresAt)}
				</p>
			)}
		</div>,
		<ReachBadge
			held="Held"
			key="reach"
			notHeld={notHeldReason(item, readAt)}
		/>,
	];
}
