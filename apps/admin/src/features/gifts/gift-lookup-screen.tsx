"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Input } from "@xolace/ui/components/input";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useQuery } from "convex/react";
import { parseAsString, useQueryState } from "nuqs";
import { type FormEvent, useState } from "react";

import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { type OnCancelGift, useCancelGift } from "./cancel-gift";
import { type AdminGift, GiftTable } from "./gift-table";

/**
 * `/gifts?code=…` (#1034): look a gift up by its code, typed any way the
 * app accepts it, to answer "my friend never got it"; cancel it if it's
 * still unclaimed.
 */
export function GiftLookupScreen() {
	// Skipped until Convex has the Clerk token (see LibraryProvider).
	const { isAuthenticated } = useConvexAuth();
	const [code, setCode] = useQueryState("code", parseAsString.withDefault(""));
	const [draft, setDraft] = useState(code);
	const gift = useQuery(
		api.admin.gifts.byCode,
		isAuthenticated && code !== "" ? { code } : "skip"
	);
	const cancel = useCancelGift();

	function submit(event: FormEvent) {
		event.preventDefault();
		setCode(draft.trim() === "" ? null : draft.trim());
	}

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Gifts</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Look a gift up by its code: who gave it, who claimed it, what the
					store sold. A user's gifts given and received are on their User
					credits page.
				</PageHeaderDescription>
			</PageHeader>

			<form className="mb-8 flex max-w-xl gap-3" onSubmit={submit}>
				<Input
					aria-label="Gift code"
					onChange={(event) => setDraft(event.target.value)}
					placeholder="K7QX-29PM"
					value={draft}
				/>
				<Button type="submit" variant="outline">
					Look up
				</Button>
			</form>

			<Result code={code} gift={gift} onCancel={cancel} />
		</>
	);
}

function Result({
	code,
	gift,
	onCancel,
}: {
	code: string;
	/** Undefined while loading; null when no gift has that code. */
	gift: AdminGift | null | undefined;
	onCancel: OnCancelGift;
}) {
	if (code === "") {
		return (
			<EmptyState
				description="Paste or type a gift code above. Case, spaces and the dash don't matter."
				pose="curious"
				title="Look a gift up"
			/>
		);
	}
	if (gift === undefined) {
		return (
			<div
				aria-live="polite"
				className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
			>
				<Spinner />
				Finding the gift…
			</div>
		);
	}
	if (gift === null) {
		return (
			<EmptyState
				description="No gift has that code on this deployment. Codes use no 0, O, 1, I or L: a code with one was mistyped."
				pose="map"
				title="No gift found"
			/>
		);
	}
	return <GiftTable empty="No gift." gifts={[gift]} onCancel={onCancel} />;
}
