"use client";

import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { FlagIcon } from "lucide-react";

import { formatCredits, formatDateTime, formatDay } from "./format";
import { GoodwillForm, type GoodwillGrant } from "./goodwill-form";
import { Section } from "./section";
import { type MakerPiece, TIER_LABEL, type UserCredits } from "./types";
import { UserCreditsHistory } from "./user-credits-history";

/**
 * One user's credits for support (#971): who, the tier and the refund flag;
 * both balances; a goodwill grant; then the activity they see in the app,
 * their ready pieces (#1004), their credit packs, refunds and goodwill
 * grants. Every credit number has
 * its talk minutes beside it.
 */
export function UserCreditsView({
	data,
	pieces,
	onGrant,
}: {
	data: UserCredits;
	/** Their ready pieces; undefined while loading. */
	pieces: readonly MakerPiece[] | undefined;
	onGrant: (grant: GoodwillGrant) => Promise<boolean>;
}) {
	return (
		<div className="flex flex-col gap-8">
			<Who data={data} />

			<Section title="Balance">
				<div className="grid gap-4 sm:grid-cols-3">
					<Tile
						caption={`Refills ${formatDay(data.balance.refillsOn)}, in the user's time zone`}
						label="Allotted"
						value={formatCredits(data.balance.allotted)}
					/>
					<Tile
						caption="Packs and goodwill. Never expire."
						label="Purchased"
						value={formatCredits(data.balance.purchased)}
					/>
					<Tile
						caption={
							data.balance.settling
								? "A talk is settling: low until it lands."
								: "What the app shows."
						}
						label="Total"
						value={formatCredits(data.balance.total)}
					/>
				</div>
			</Section>

			<Card>
				<CardHeader>
					<CardTitle>Grant goodwill credits</CardTitle>
					<CardDescription>
						For something Xolace got wrong. The user sees “Goodwill” in their
						activity; the reason stays here.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<GoodwillForm key={data.profileId} onGrant={onGrant} />
				</CardContent>
			</Card>

			<UserCreditsHistory data={data} pieces={pieces} />
		</div>
	);
}

function Who({ data }: { data: UserCredits }) {
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Badge variant={data.tier === "plus" ? "lavender" : "neutral"}>
				{TIER_LABEL[data.tier]}
			</Badge>
			<span className="type-small text-ink-muted">
				Profile <code>{data.profileId}</code>
			</span>
			{data.clerkUserId ? (
				<span className="type-small text-ink-muted">
					Clerk <code>{data.clerkUserId}</code>
				</span>
			) : null}
			{data.flaggedAt === null ? null : (
				<Badge variant="coral">
					<FlagIcon />
					Flagged for repeated refunds · {formatDateTime(data.flaggedAt)}
				</Badge>
			)}
		</div>
	);
}

function Tile({
	label,
	value,
	caption,
}: {
	label: string;
	value: string;
	caption: string;
}) {
	return (
		<div className="lip depth-md flex flex-col gap-2 rounded-lg border-2 border-line bg-surface px-5 py-4">
			<span className="type-eyebrow text-ink-muted">{label}</span>
			<span className="type-body-lg font-semibold text-ink">{value}</span>
			<span className="type-small text-ink-muted">{caption}</span>
		</div>
	);
}
