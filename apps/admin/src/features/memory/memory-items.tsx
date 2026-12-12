import { Badge } from "@xolace/ui/components/badge";
import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";

import { originLabel, STATUS_LABEL, sourceLabel, TYPE_LABEL } from "./labels";
import type { MemoryItemVersion, UserMemory } from "./types";

const HEAD = ["Item", "Type", "Source", "Said", "Status", "Version", "Readers"];

/**
 * Their memory items, each chain's versions together, newest first. An older
 * version or a declined item is kept but held by no reader.
 */
export function MemoryItems({ chains }: { chains: UserMemory["chains"] }) {
	const rows = chains.flatMap(({ versions }) =>
		versions.map((item, i) => ({
			cells: cellsOf(item, i > 0),
			key: item.id,
		}))
	);
	return (
		<ListTable
			empty="Memory keeps no items for them."
			head={HEAD}
			rows={rows}
		/>
	);
}

function cellsOf(item: MemoryItemVersion, older: boolean) {
	return [
		<div className={older ? "pl-4 text-ink-muted" : undefined} key="text">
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
		originLabel(item.origin),
		STATUS_LABEL[item.status],
		`v${item.version}${item.latest ? "" : " (older)"}`,
		item.inReach ? (
			<Badge key="reach" variant="mint">
				Held
			</Badge>
		) : (
			<Badge key="reach" variant="neutral">
				Not held
			</Badge>
		),
	];
}
