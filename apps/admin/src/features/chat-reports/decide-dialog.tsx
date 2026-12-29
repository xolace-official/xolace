"use client";

import { Checkbox } from "@xolace/ui/components/checkbox";
import { Input } from "@xolace/ui/components/input";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "@xolace/ui/components/toggle-group";
import { useState } from "react";
import { AskDialog } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import {
	type Action,
	canAlsoHide,
	DECISIONS,
	endsLater,
	questionOf,
} from "./decisions";
import { LENGTH_LABEL, LENGTHS, type Length } from "./outcomes";
import type { Report } from "./report-model";

/** Typed before a ban, so that no press alone is enough. */
const BAN_WORD = "ban";

export interface Terms {
	alsoHide?: boolean;
	length?: Length;
}

export const runningUntil = (until: number) =>
	`They're restricted until ${formatDateTime(until)}. A new one has to end later. To shorten it, lift it first.`;

/**
 * Asks once more before a report is closed, with what else that decision needs. Mounted anew each
 * time it is asked, so nothing picked or typed the last time counts.
 */
export function DecideDialog({
	action,
	isOpen,
	isSending,
	onAct,
	onOpenChange,
	report,
	sent,
}: {
	action: Action;
	isOpen: boolean;
	isSending: boolean;
	onAct: (terms: Terms) => void;
	onOpenChange: (isOpen: boolean) => void;
	report: Report;
	/** What it was sent with, while that has no answer. It may still go through, so nothing else can. */
	sent?: Terms;
}) {
	const isSent = sent !== undefined;
	const [length, setLength] = useState(sent?.length);
	const [isHiding, setIsHiding] = useState(!isSent || sent.alsoHide === true);
	const [word, setWord] = useState("");
	const canHide = canAlsoHide(action, report) || sent?.alsoHide === true;
	const isReady =
		isSent ||
		((action !== "restrict" || length !== undefined) &&
			(action !== "ban" || word.trim().toLowerCase() === BAN_WORD));

	return (
		<AskDialog
			canAct={isReady}
			cancel="Cancel"
			destructive={DECISIONS[action].isDestructive}
			onAct={() =>
				onAct({
					...(canHide && isHiding && { alsoHide: true }),
					...(action === "restrict" && { length }),
				})
			}
			onOpenChange={onOpenChange}
			open={isOpen}
			question={questionOf(action, report)}
		>
			{isSent && !isSending ? (
				<p>No answer yet. It may still go through.</p>
			) : null}
			{action === "restrict" ? (
				<LengthField
					acts={report.acts}
					isLocked={isSent}
					length={length}
					onPick={setLength}
				/>
			) : null}
			{canHide ? (
				// biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is the control
				<label className="type-body flex cursor-pointer items-start gap-3 text-ink">
					<Checkbox
						checked={isHiding}
						disabled={isSent}
						onCheckedChange={setIsHiding}
					/>
					<span>
						Also hide the message, for both people. It can't be put back.
					</span>
				</label>
			) : null}
			{action === "ban" ? (
				// biome-ignore lint/a11y/noLabelWithoutControl: the input inside is the control
				<label className="type-body flex flex-col gap-2 text-ink">
					<span>
						Type <strong>{BAN_WORD}</strong> to confirm
					</span>
					<Input
						autoCapitalize="none"
						autoComplete="off"
						disabled={isSent}
						onChange={({ target }) => setWord(target.value)}
						spellCheck={false}
						value={isSent ? BAN_WORD : word}
					/>
				</label>
			) : null}
		</AskDialog>
	);
}

function LengthField({
	acts,
	isLocked,
	length,
	onPick,
}: {
	acts: Report["acts"];
	isLocked: boolean;
	length: Length | undefined;
	onPick: (length: Length | undefined) => void;
}) {
	const now = useMinuteNow();
	return (
		<div className="flex flex-col gap-2">
			<span className="type-body-strong text-ink" id="restrict-length">
				For how long?
			</span>
			<ToggleGroup
				aria-labelledby="restrict-length"
				onValueChange={(next) => onPick(LENGTHS.find((one) => one === next[0]))}
				value={length ? [length] : []}
				variant="outline"
			>
				{LENGTHS.map((one) => (
					<ToggleGroupItem
						disabled={isLocked || !endsLater(one, acts, now)}
						key={one}
						value={one}
					>
						{LENGTH_LABEL[one]}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			{acts.restrictedUntil === undefined ? null : (
				<p className="type-small text-ink-muted">
					{runningUntil(acts.restrictedUntil)}
				</p>
			)}
		</div>
	);
}
