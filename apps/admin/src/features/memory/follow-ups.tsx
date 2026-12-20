import { Badge } from "@xolace/ui/components/badge";

import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";

import { OutcomeCell, ToolsCell } from "./follow-up-outcomes";
import {
	ANCHOR_ANSWER_LABEL,
	ANCHOR_KIND_LABEL,
	RESPONSE_LABEL,
} from "./labels";
import { NamedItem } from "./named-item";
import type { UserMemory } from "./types";

type FollowUp = UserMemory["followUps"][number];

const HEAD = ["Follow-up", "Asked about", "Answer", "Tools named", "Outcome"];

/**
 * Their follow-ups, newest first (#1114): what each asked about, how they
 * answered, and the outcome event that answer recorded, so staff can see why
 * a tool rose or faded. Never an acute follow-up or one about a crisis
 * session; an item forgotten since shows as gone, without its words.
 */
export function FollowUps({
	capped,
	followUps,
}: {
	capped: boolean;
	followUps: FollowUp[];
}) {
	return (
		<>
			{capped ? (
				<p className="text-ink-muted text-sm">
					They have more follow-ups than this view reads: the oldest are left
					out.
				</p>
			) : null}
			<ListTable
				empty="No follow-ups to show."
				head={HEAD}
				rows={followUps.map((f) => ({
					cells: [
						<FollowUpCell followUp={f} key="card" />,
						<AnchorCell anchor={f.anchor} key="anchor" />,
						<AnswerCell followUp={f} key="answer" />,
						<ToolsCell followUp={f} key="tools" />,
						<OutcomeCell key="outcome" outcomes={f.outcomes} />,
					],
					key: f.id,
				}))}
			/>
		</>
	);
}

function FollowUpCell({ followUp }: { followUp: FollowUp }) {
	return (
		<div className="text-sm">
			<p>{formatDateTime(followUp.createdAt)}</p>
			<p className="text-ink-muted">
				{followUp.status}, {followUp.tier}
				{followUp.escalationDerived ? ", after an escalation" : ""}
			</p>
			<p className="font-mono text-ink-muted text-xs">
				{followUp.sessionId ?? "no session"}
			</p>
		</div>
	);
}

function AnchorCell({ anchor }: { anchor: FollowUp["anchor"] }) {
	const kind = anchor.kind ? ANCHOR_KIND_LABEL[anchor.kind] : "Mirror";
	return (
		<div className="flex flex-col gap-1 text-sm">
			<p className="flex flex-wrap items-center gap-2">
				<span>{kind}</span>
				{anchor.kind ? null : (
					<span className="text-ink-muted text-xs">no anchor stored</span>
				)}
				{anchor.date ? (
					<span className="text-ink-muted text-xs">on {anchor.date}</span>
				) : null}
				{anchor.touchesCare ? (
					<Badge variant="neutral">Touches care</Badge>
				) : null}
			</p>
			{anchor.itemStored ? <NamedItem item={anchor.item} /> : null}
			{anchor.questions ? (
				<ul className="text-ink-muted">
					<li>“{anchor.questions.before}”</li>
					{anchor.questions.after ? (
						<li>After its day: “{anchor.questions.after}”</li>
					) : null}
				</ul>
			) : null}
		</div>
	);
}

function AnswerCell({ followUp }: { followUp: FollowUp }) {
	if (followUp.response === undefined) {
		return <span className="text-ink-muted text-sm">Not answered</span>;
	}
	const reads = RESPONSE_LABEL[followUp.response];
	return (
		<div className="text-sm">
			{followUp.anchorAnswer ? (
				<>
					<p>{ANCHOR_ANSWER_LABEL[followUp.anchorAnswer]}</p>
					<p className="text-ink-muted">reads as {reads}</p>
				</>
			) : (
				<>
					<p>{reads}</p>
					{followUp.anchor.kind && followUp.anchor.kind !== "mirror" ? (
						<p className="text-ink-muted">a feeling, not the anchor's answer</p>
					) : null}
				</>
			)}
			{followUp.resolvedAt === undefined ? null : (
				<p className="text-ink-muted text-xs">
					{formatDateTime(followUp.resolvedAt)}
				</p>
			)}
		</div>
	);
}
