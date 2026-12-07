"use client";

import type { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { Badge } from "@xolace/ui/components/badge";
import type { FunctionReturnType } from "convex/server";
import type { Route } from "next";
import Link from "next/link";

import { formatCredits, formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";

import { CancelGift, type OnCancelGift } from "./cancel-gift";

/** A gift as staff see it (`api.admin.gifts`, #1034): facts, never the name or note. */
export type AdminGift = NonNullable<
	FunctionReturnType<typeof api.admin.gifts.byCode>
>;
type GrantState = NonNullable<AdminGift["plusGrant"]>["state"];

/** A Plus month's grant (#1028–#1033), as staff read it. */
const GRANT_LABEL: Record<GrantState, string> = {
	forfeited: "Forfeited with the claimer's account",
	granted: "Granted",
	refunded: "Refunded",
	revoking: "Being revoked",
	stopped: "Grant stopped",
	trying: "Being granted",
	waiting: "Waiting for their Plus to end",
};

/** Whether staff may cancel it: unclaimed, and not a Plus month held for its claimer. */
const canCancel = (gift: AdminGift) =>
	gift.status === "unclaimed" && gift.claimerProfileId === undefined;

/**
 * Gifts in a table: what it is, its status with when it changed, giver and
 * claimer (each a link to their credits), the store product and
 * transaction, and a cancel button where staff may cancel it.
 */
export function GiftTable({
	gifts,
	empty,
	onCancel,
}: {
	gifts: readonly AdminGift[];
	empty: string;
	onCancel: OnCancelGift;
}) {
	return (
		<ListTable
			empty={empty}
			head={[
				"Bought",
				"Code",
				"Gift",
				"Status",
				"Giver",
				"Claimer",
				"Store",
				"",
			]}
			rows={gifts.map((gift) => ({
				cells: [
					formatDateTime(gift.createdAt),
					<code key="code">{gift.code}</code>,
					<span className="flex flex-col gap-1" key="gift">
						{gift.credits === undefined
							? "1 month of Xolace+"
							: formatCredits(gift.credits)}
						{gift.signed || gift.noted ? (
							<span className="type-small text-ink-muted">
								{signedLabel(gift)}
							</span>
						) : null}
					</span>,
					<GiftStatus gift={gift} key="status" />,
					<ProfileLink
						id={gift.giverProfileId}
						key="giver"
						missing="Deleted"
					/>,
					<ProfileLink id={gift.claimerProfileId} key="claimer" missing="—" />,
					<span className="flex flex-col gap-1" key="store">
						{gift.productId}
						<code className="type-small text-ink-muted">
							{gift.transactionId}
						</code>
					</span>,
					canCancel(gift) ? (
						<CancelGift gift={gift} key="cancel" onCancel={onCancel} />
					) : null,
				],
				key: gift._id,
			}))}
		/>
	);
}

/** Whether the giver signed it; their words stay with the gift. */
function signedLabel(gift: AdminGift) {
	if (gift.signed) {
		return gift.noted ? "Signed, with a note" : "Signed";
	}
	return "Unsigned, with a note";
}

function GiftStatus({ gift }: { gift: AdminGift }) {
	const held =
		gift.status === "unclaimed" && gift.claimerProfileId !== undefined;
	return (
		<span className="flex flex-col items-start gap-1">
			<span className="flex flex-wrap items-center gap-2">
				{held ? (
					<Badge variant="sky">Held for its claimer</Badge>
				) : (
					<Badge variant={STATUS[gift.status].variant}>
						{STATUS[gift.status].label}
					</Badge>
				)}
				{gift.status !== "refunded" && gift.refundedAt !== undefined ? (
					<Badge variant="coral">Refunded</Badge>
				) : null}
			</span>
			{gift.claimedAt === undefined ? null : (
				<span className="type-small text-ink-muted">
					Claimed {formatDateTime(gift.claimedAt)}
				</span>
			)}
			{gift.refundedAt === undefined ? null : (
				<span className="type-small text-ink-muted">
					Refunded {formatDateTime(gift.refundedAt)}
				</span>
			)}
			{gift.cancelledAt === undefined ? null : (
				<span className="type-small text-ink-muted">
					Cancelled {formatDateTime(gift.cancelledAt)} by{" "}
					<code>{gift.cancelledBy}</code>
				</span>
			)}
			{gift.plusGrant === undefined ? null : (
				<span className="type-small text-ink-muted">
					{GRANT_LABEL[gift.plusGrant.state]}
					{gift.plusGrant.endsAt === undefined
						? null
						: ` · ends ${formatDateTime(gift.plusGrant.endsAt)}`}
				</span>
			)}
		</span>
	);
}

const STATUS = {
	cancelled: { label: "Cancelled", variant: "neutral" },
	claimed: { label: "Claimed", variant: "mint" },
	refunded: { label: "Refunded", variant: "coral" },
	unclaimed: { label: "Unclaimed", variant: "lavender" },
} as const satisfies Record<
	AdminGift["status"],
	{ label: string; variant: string }
>;

function ProfileLink({
	id,
	missing,
}: {
	id?: Id<"emotional_profiles">;
	missing: string;
}) {
	if (id === undefined) {
		return <span className="text-ink-muted">{missing}</span>;
	}
	return (
		<Link
			className="font-mono text-ink underline-offset-4 hover:underline"
			href={`/credits?user=${encodeURIComponent(id)}` as Route}
		>
			{id}
		</Link>
	);
}
