"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Input } from "@xolace/ui/components/input";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { parseAsString, useQueryState } from "nuqs";
import { type FormEvent, useState } from "react";

import { runAction } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { formatCredits } from "./format";
import type { GoodwillGrant } from "./goodwill-form";
import type { MakerPiece, UserCredits } from "./types";
import { useHeld } from "./use-held";
import { useMinuteNow } from "./use-minute-now";
import { UserCreditsView } from "./user-credits-view";

/**
 * `/credits?user=…`: look a user up by Clerk user id (`user_…`, found by
 * email in the Clerk dashboard) or profile id, then see their credits and
 * grant goodwill. A looked-up user is a link.
 */
export function UserCreditsScreen() {
	// Skipped until Convex has the Clerk token (see LibraryProvider).
	const { isAuthenticated } = useConvexAuth();
	const [lookup, setLookup] = useQueryState(
		"user",
		parseAsString.withDefault("")
	);
	const [draft, setDraft] = useState(lookup);
	// Display only: the next write refills on the server's clock. Moves on
	// with the clock, so a refill coming due shows without a reload.
	const now = useMinuteNow();
	// Held while the next minute's result loads, so the page doesn't blank
	// each minute; a new lookup still starts empty.
	const data = useHeld(
		useQuery(
			api.admin.credits.userCredits,
			isAuthenticated && lookup !== "" ? { lookup, now } : "skip"
		),
		lookup
	);
	const pieces = useQuery(
		api.admin.pieces.makerPieces,
		isAuthenticated && data ? { profileId: data.profileId } : "skip"
	);
	const grant = useMutation(api.admin.credits.grantGoodwill);

	function submit(event: FormEvent) {
		event.preventDefault();
		setLookup(draft.trim() === "" ? null : draft.trim());
	}

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>User credits</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					A user's allotted and purchased credits, what moved them, their packs
					and refunds. Find their Clerk user id by email in the Clerk dashboard;
					Xolace keeps no emails.
				</PageHeaderDescription>
			</PageHeader>

			<form className="mb-8 flex max-w-xl gap-3" onSubmit={submit}>
				<Input
					aria-label="Clerk user id or profile id"
					onChange={(event) => setDraft(event.target.value)}
					placeholder="user_2abc… or a profile id"
					value={draft}
				/>
				<Button type="submit" variant="outline">
					Look up
				</Button>
			</form>

			<Result
				data={data}
				lookup={lookup}
				onGrant={(args, profileId) =>
					runAction(
						() => grant({ ...args, profileId }),
						`Granted ${formatCredits(args.credits)}`
					)
				}
				pieces={pieces}
			/>
		</>
	);
}

function Result({
	lookup,
	data,
	pieces,
	onGrant,
}: {
	lookup: string;
	pieces: readonly MakerPiece[] | undefined;
	/** Undefined while loading; null when the lookup names no one. */
	data: UserCredits | null | undefined;
	onGrant: (
		grant: GoodwillGrant,
		profileId: UserCredits["profileId"]
	) => Promise<boolean>;
}) {
	if (lookup === "") {
		return (
			<EmptyState
				description="Paste a Clerk user id or a profile id above."
				pose="curious"
				title="Look someone up"
			/>
		);
	}
	if (data === undefined) {
		return (
			<div
				aria-live="polite"
				className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
			>
				<Spinner />
				Reading their credits…
			</div>
		);
	}
	if (data === null) {
		return (
			<EmptyState
				description="No user has that Clerk user id or profile id on this deployment. They may never have signed in to the app, or their account was deleted."
				pose="map"
				title="No one found"
			/>
		);
	}
	return (
		<UserCreditsView
			data={data}
			onGrant={(grant) => onGrant(grant, data.profileId)}
			pieces={pieces}
		/>
	);
}
