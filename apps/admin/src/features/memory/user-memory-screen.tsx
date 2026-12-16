"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Input } from "@xolace/ui/components/input";
import { Spinner } from "@xolace/ui/components/spinner";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import type { UserMemory } from "./types";
import { UserMemoryView } from "./user-memory-view";

type Look =
	| { state: "idle" }
	| { state: "loading" }
	| { state: "done"; data: UserMemory | null; readAt: number };

/**
 * `/memory`: look at one user's memory by Clerk user id (#1085). Each look
 * is a mutation that writes an audit row, so it runs only when staff press
 * Look up, never on load or reload.
 */
export function UserMemoryScreen() {
	const viewUserMemory = useMutation(api.admin.memoryView.viewUserMemory);
	const [draft, setDraft] = useState("");
	const [look, setLook] = useState<Look>({ state: "idle" });

	async function submit(event: FormEvent) {
		event.preventDefault();
		const clerkUserId = draft.trim();
		if (clerkUserId === "") {
			return;
		}
		setLook({ state: "loading" });
		try {
			const data = await viewUserMemory({ clerkUserId });
			setLook({ data, readAt: Date.now(), state: "done" });
		} catch (error) {
			toast.error(errorMessage(error));
			setLook({ state: "idle" });
		}
	}

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>User memory</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What Xolace remembers about one user, to debug a recall report: their
					memory items, the memory profile, their follow-ups and the outcome
					events they recorded, and the sessions behind them. Read-only; every
					look is recorded with your name. Forgotten items and crisis sessions
					never show.
				</PageHeaderDescription>
			</PageHeader>

			<form className="mb-8 flex max-w-xl gap-3" onSubmit={submit}>
				<Input
					aria-label="Clerk user id"
					onChange={(event) => setDraft(event.target.value)}
					placeholder="user_2abc…"
					value={draft}
				/>
				<Button
					disabled={look.state === "loading"}
					type="submit"
					variant="outline"
				>
					Look up
				</Button>
			</form>

			<Result look={look} />
		</>
	);
}

function Result({ look }: { look: Look }) {
	if (look.state === "idle") {
		return (
			<EmptyState
				description="Paste a Clerk user id above. Find it by email in the Clerk dashboard; Xolace keeps no emails."
				pose="curious"
				title="Look someone up"
			/>
		);
	}
	if (look.state === "loading") {
		return (
			<div
				aria-live="polite"
				className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
			>
				<Spinner />
				Reading their memory…
			</div>
		);
	}
	if (look.data === null) {
		return (
			<EmptyState
				description="No user has that Clerk user id on this deployment. They may never have signed in to the app, or their account was deleted."
				pose="map"
				title="No one found"
			/>
		);
	}
	return <UserMemoryView data={look.data} readAt={look.readAt} />;
}
