"use client";

import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { MEMORY_BACKFILL_MAX_NAMED_USERS } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import { FieldGroup, FieldLegend, FieldSet } from "@xolace/ui/components/field";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";

import { parseClerkIds, type Refusal, refusalOf } from "./backfill-model";
import { NamedUsers, UnknownIds } from "./named-users";
import { RefusalAlert } from "./refusal-alert";

type Scope = "active" | "users";

const SCOPES: { label: string; value: Scope }[] = [
	{ label: "Everyone active in the last 90 days", value: "active" },
	{ label: "Named users, by Clerk user id", value: "users" },
];

/**
 * Plan a memory backfill (#1086). Planning only finds and counts, so it's
 * free; the run waits, `ready`, until staff start it on its own screen.
 */
export function PlanForm({
	onPlanned,
}: {
	onPlanned: (backfillId: Id<"memory_backfills">) => void;
}) {
	const plan = useMutation(api.admin.memoryBackfill.planBackfill);
	const [scope, setScope] = useState<Scope>("active");
	const [idsText, setIdsText] = useState("");
	const [fullHistory, setFullHistory] = useState(false);
	const [pending, setPending] = useState(false);
	const [unknown, setUnknown] = useState<string[]>([]);
	const [refusal, setRefusal] = useState<Refusal | null>(null);

	const ids = parseClerkIds(idsText);
	const overLimit = ids.length > MEMORY_BACKFILL_MAX_NAMED_USERS;
	const named = scope === "users";
	const ready = !named || (ids.length > 0 && !overLimit);

	/** What the last plan said, cleared once the form is edited. */
	function clearOutcome() {
		setUnknown([]);
		setRefusal(null);
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!ready || pending) {
			return;
		}
		setPending(true);
		clearOutcome();
		try {
			const args = named
				? { clerkUserIds: ids, ...(fullHistory ? { fullHistory } : {}) }
				: {};
			const result = await plan(args);
			setUnknown(result.unknown);
			onPlanned(result.backfillId);
		} catch (error) {
			setRefusal(refusalOf(error));
		}
		setPending(false);
	}

	return (
		<form noValidate onSubmit={submit}>
			<FieldGroup>
				<p className="type-body text-ink-muted">
					Planning is free: it finds the users and counts their sessions, model
					calls and estimated cost. Nothing is read until you start the run.
					Starting it spends money.
				</p>
				<FieldSet>
					<FieldLegend>Who</FieldLegend>
					{SCOPES.map(({ label, value }) => (
						<label
							className="type-body flex items-center gap-2 text-ink"
							key={value}
						>
							<input
								checked={scope === value}
								className="size-4 accent-lavender"
								disabled={pending}
								name="backfill-scope"
								onChange={() => {
									setScope(value);
									clearOutcome();
								}}
								type="radio"
								value={value}
							/>
							{label}
						</label>
					))}
				</FieldSet>
				{named ? (
					<NamedUsers
						count={ids.length}
						disabled={pending}
						fullHistory={fullHistory}
						idsText={idsText}
						onFullHistory={(on) => {
							setFullHistory(on);
							clearOutcome();
						}}
						onIdsText={(text) => {
							setIdsText(text);
							clearOutcome();
						}}
						overLimit={overLimit}
					/>
				) : null}
				<div>
					<Button disabled={!ready || pending} type="submit">
						{pending ? "Planning…" : "Plan run (free)"}
					</Button>
				</div>
				{unknown.length > 0 ? <UnknownIds ids={unknown} /> : null}
				{refusal ? (
					<RefusalAlert refusal={refusal} title="Not planned" />
				) : null}
			</FieldGroup>
		</form>
	);
}
