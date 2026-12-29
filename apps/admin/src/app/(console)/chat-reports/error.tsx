"use client";

import { Button } from "@xolace/ui/components/button";

import { EmptyState } from "@/features/flux/empty-state";

/** A query failed, as when someone is no longer staff: Convex throws it as the page draws. */
export default function ChatReportsError({ retry }: { retry: () => void }) {
	return (
		<EmptyState
			action={<Button onClick={() => retry()}>Try again</Button>}
			description="Check your connection and try again."
			pose="curious"
			title="Couldn't load the chat reports"
		/>
	);
}
