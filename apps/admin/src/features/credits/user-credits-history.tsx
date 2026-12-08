"use client";

import { Badge } from "@xolace/ui/components/badge";

import { formatCredits, formatDateTime, formatSignedCredits } from "./format";
import { ListTable } from "./list-table";
import { MakerPieces } from "./maker-pieces";
import { Section } from "./section";
import {
	type ActivityEntry,
	KIND_LABEL,
	type MakerPiece,
	type UserCredits,
} from "./types";

/**
 * The history half of one user's credits (#971): the activity they see in
 * the app, plus the talks that cost nothing (marked "Not charged"), their
 * ready pieces (#1004: facts and titles only; undefined while loading),
 * then their credit packs, refunds and goodwill grants, newest first.
 */
export function UserCreditsHistory({
	data,
	pieces,
}: {
	data: UserCredits;
	pieces: readonly MakerPiece[] | undefined;
}) {
	return (
		<>
			<Section title="Activity">
				<ListTable
					empty="No activity yet."
					head={["When", "What", "Credits"]}
					rows={data.activity.map((entry) => ({
						cells: [
							formatDateTime(entry.at),
							<span className="flex items-center gap-2" key="what">
								{KIND_LABEL[entry.kind] ?? KIND_LABEL.other}
								{entry.pending ? (
									<Badge variant="ember">In progress</Badge>
								) : null}
								{isFreeTalk(entry) ? <Badge>Not charged</Badge> : null}
							</span>,
							formatSignedCredits(entry.credits),
						],
						key: entry.id,
					}))}
				/>
			</Section>

			<MakerPieces pieces={pieces} />

			<Section title="Credit packs">
				<ListTable
					empty="No credit packs."
					head={["Granted", "Pack", "Credits", "From", "Transaction"]}
					rows={data.packGrants.map((grant) => ({
						cells: [
							formatDateTime(grant.grantedAt),
							<span className="flex items-center gap-2" key="pack">
								{grant.productId}
								{grant.refunded ? (
									<Badge variant="coral">Refunded</Badge>
								) : null}
							</span>,
							formatCredits(grant.credits),
							grant.source === "webhook" ? "Store webhook" : "App claim",
							<code key="txn">{grant.transactionId}</code>,
						],
						key: grant.transactionId,
					}))}
				/>
			</Section>

			<Section title="Refunded packs">
				<ListTable
					empty="No refunded packs."
					head={["Refunded", "Pack", "Asked back", "Taken back", "Transaction"]}
					rows={data.packRefunds.map((refund) => ({
						cells: [
							formatDateTime(refund.refundedAt),
							<span className="flex items-center gap-2" key="pack">
								{refund.productId}
								{refund.giftId === undefined ? null : (
									<Badge variant="lavender">Gift</Badge>
								)}
							</span>,
							formatCredits(refund.requested),
							formatCredits(refund.takenBack),
							<code key="txn">{refund.transactionId}</code>,
						],
						key: refund.transactionId,
					}))}
				/>
				<p className="type-small text-ink-muted">
					Only purchased credits available at the refund are taken back, never
					below zero; the rest of a spent pack isn't chased. A “Gift” row is a
					gift this user claimed that its giver had refunded.
				</p>
			</Section>

			<Section title="Goodwill grants">
				<ListTable
					empty="No goodwill grants."
					head={["Granted", "Credits", "Reason", "By"]}
					rows={data.goodwillGrants.map((grant) => ({
						cells: [
							formatDateTime(grant.createdAt),
							formatCredits(grant.credits),
							<span className="whitespace-normal" key="reason">
								{grant.reason}
							</span>,
							<code key="by">{grant.adminClerkUserId}</code>,
						],
						key: grant._id,
					}))}
				/>
			</Section>
		</>
	);
}

/** A settled talk under the minimum: the user's own activity leaves it out. */
const isFreeTalk = (entry: ActivityEntry) =>
	entry.kind === "talk" && entry.credits === 0 && !entry.pending;
