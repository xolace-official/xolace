"use client";

import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

import { Section } from "@/features/credits/section";

import type { OnCancelGift } from "./cancel-gift";
import { GiftTable } from "./gift-table";

export type GiftsOfProfile = FunctionReturnType<
	typeof api.admin.gifts.ofProfile
>;

/**
 * A profile's gifts on their credits view (#1034): the gifts they gave and
 * the gifts they received, newest bought first (received ones too, not by
 * when claimed), the latest 50 of each. Undefined while loading.
 */
export function ProfileGifts({
	gifts,
	onCancel,
}: {
	gifts: GiftsOfProfile | undefined;
	onCancel: OnCancelGift;
}) {
	const loading = gifts === undefined;
	return (
		<>
			<Section title="Gifts given">
				<GiftTable
					empty={loading ? "Reading their gifts…" : "No gifts given."}
					gifts={gifts?.given ?? []}
					onCancel={onCancel}
				/>
				{gifts?.moreGiven ? <Cut /> : null}
			</Section>
			<Section title="Gifts received">
				<GiftTable
					empty={loading ? "Reading their gifts…" : "No gifts received."}
					gifts={gifts?.received ?? []}
					onCancel={onCancel}
				/>
				{gifts?.moreReceived ? <Cut /> : null}
				<p className="type-small text-ink-muted">
					Facts only: staff see whether a gift was signed, never the name or
					note. A Plus month “held for its claimer” is theirs while it's
					granted. Goodwill stays a goodwill grant above, never a gift.
				</p>
			</Section>
		</>
	);
}

function Cut() {
	return (
		<p className="type-small text-ink-muted">
			The 50 bought most recently only. Look an older one up by its code on
			Gifts.
		</p>
	);
}
