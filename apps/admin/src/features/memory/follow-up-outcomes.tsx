import type { ReactNode } from "react";

import { formatDateTime } from "@/features/credits/format";

import { RESPONSE_LABEL } from "./labels";
import { NamedItem } from "./named-item";
import type { UserMemory } from "./types";

type FollowUp = UserMemory["followUps"][number];
type Outcome = FollowUp["outcomes"][number];

const weight = (n: number) => n.toFixed(2);

/** The tools its follow-up named: What helped?'s pick, one undone, I'll do it. */
export function ToolsCell({ followUp }: { followUp: FollowUp }) {
	const { picked, started, undone } = followUp;
	if (!(picked || started || undone)) {
		return <span className="text-ink-muted text-sm">None</span>;
	}
	return (
		<dl className="flex flex-col gap-1 text-sm">
			{picked ? (
				<Named at={picked.at} label="What helped? pick">
					<NamedItem item={picked.item} />
				</Named>
			) : null}
			{undone ? (
				<Named at={undone.at} label="Pick undone">
					<NamedItem item={undone.item} />
				</Named>
			) : null}
			{started ? (
				<Named
					at={started.at}
					label={
						started.creditedAt === undefined
							? "I'll do it"
							: `I'll do it, spent ${formatDateTime(started.creditedAt)}`
					}
				>
					<NamedItem item={started.item} />
				</Named>
			) : null}
		</dl>
	);
}

function Named({
	at,
	children,
	label,
}: {
	at: number;
	children: ReactNode;
	label: string;
}) {
	return (
		<div>
			<dt className="text-ink-muted text-xs">
				{label}, {formatDateTime(at)}
			</dt>
			<dd>{children}</dd>
		</div>
	);
}

/**
 * The outcome event its answer recorded: the tool credited and how far its
 * weight moved, the guess a pick replaced, an I'll do it it spent. Events
 * from before #1109 kept no weight before.
 */
export function OutcomeCell({ outcomes }: { outcomes: Outcome[] }) {
	if (outcomes.length === 0) {
		return <span className="text-ink-muted text-sm">No tool credited</span>;
	}
	return (
		<ul className="flex flex-col gap-2 text-sm">
			{outcomes.map((o) => (
				<li key={o.id}>
					<NamedItem item={o.tool} />
					<p className="text-ink-muted">
						{RESPONSE_LABEL[o.answer]}: <WeightMove outcome={o} />
					</p>
					{o.replaced ? (
						<div className="text-ink-muted">
							Replaced the guess
							{o.replaced.spentStart ? " (and gave back its I'll do it)" : ""}:
							<NamedItem item={o.replaced.item} />
						</div>
					) : null}
					{o.spentStartOf ? (
						<p className="text-ink-muted text-xs">
							Spent the I'll do it of {o.spentStartOf}
						</p>
					) : null}
					<p className="text-ink-muted text-xs">{formatDateTime(o.at)}</p>
				</li>
			))}
		</ul>
	);
}

function WeightMove({ outcome }: { outcome: Outcome }) {
	if (outcome.weightBefore === undefined) {
		return (
			<span>
				weight now {weight(outcome.weightAfter)} (before not recorded)
			</span>
		);
	}
	const moved = outcome.weightAfter - outcome.weightBefore;
	return (
		<span>
			{weight(outcome.weightBefore)} → {weight(outcome.weightAfter)} (
			{moved >= 0 ? "+" : ""}
			{weight(moved)})
		</span>
	);
}
