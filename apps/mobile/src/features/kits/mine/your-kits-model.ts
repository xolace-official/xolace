import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { peopleIn } from "../going/going-model";
import { type DeviceContact, orphanFills } from "../items/device-fills";
import { YOUR_KITS } from "./copy";

type MineRead = FunctionReturnType<typeof api.kits.mine.list>;
type MadeRead = FunctionReturnType<typeof api.kits.mine.made>;
type NoticeRow = FunctionReturnType<typeof api.kits.notices.list>[number];
type OfferRead = FunctionReturnType<typeof api.kits.make.offer>;
export type MadeRow = NonNullable<MadeRead>[number];
export type MakeOffer = NonNullable<OfferRead>;
export type InstalledRow = NonNullable<MineRead>["installed"][number];

/** A kit of theirs, and how many made from it are on the shelf since they last looked. */
export interface RemixNotice {
	kitName: string;
	times: number;
}

/** A kit of theirs whose numbers show for the first time (#1254). */
export type NumbersNotice = Pick<ReviewNotice, "id" | "kitId" | "kitName">;

const DECISIONS = [
	"approved",
	"changes_asked",
	"rejected",
	"update_approved",
	"update_changes_asked",
	"update_rejected",
	"appeal_rejected",
	"content_changes_asked",
	"link_rejected",
	"delisted",
	"delisted_by_report",
	"relisted",
	"submissions_paused",
	"report_looked_at",
	"taken_down",
	"item_taken_down",
	"copy_taken_down",
	"copy_item_taken_down",
] as const;
/** Said whatever came after it: neither is where a kit of theirs stands (#1247). */
const APART: ReadonlySet<ReviewNotice["kind"]> = new Set([
	"report_looked_at",
	"submissions_paused",
]);
/**
 * What the team decided on a kit of theirs, a new version, an appeal or a report,
 * and why (#1244, #1245, #1247), that it looked at one they reported, or that one
 * they had, or an item of it, was taken down (#1248).
 */
export interface ReviewNotice
	extends Pick<NoticeRow, "item" | "kitName" | "note" | "reason"> {
	id: string;
	kind: (typeof DECISIONS)[number];
	kitId: string;
}

export type YourKitsState =
	| { phase: "loading" }
	/** Kits are switched off: the screen says so, and You hides its row. */
	| { phase: "closed" }
	| {
			phase: "ready";
			installed: InstalledRow[];
			made: MadeRow[];
			/** "Make them a kit", once enough of their own tools keep helping. */
			offer: MakeOffer | null;
	  };

/**
 * What "Your kits" draws: the offer to make one, the kits they made, and the
 * ones they added. Their copy of a kit they made shows only under Kits you made.
 */
export function yourKitsState(
	read: MineRead | undefined,
	made?: MadeRead,
	offer?: OfferRead
): YourKitsState {
	if (read === undefined) {
		return { phase: "loading" };
	}
	if (read === null) {
		return { phase: "closed" };
	}
	return {
		installed: read.installed.filter((row) => !row.madeByYou),
		made: made ?? [],
		offer: offer ?? null,
		phase: "ready",
	};
}

/** The notices this build can show: a kind it doesn't know stays unseen, for one that does. */
export const knownNotices = <N extends Pick<NoticeRow, "kind">>(
	notices: readonly N[]
): N[] =>
	notices.filter(
		({ kind }) =>
			kind === "remixed" || kind === "first_numbers" || decisionOf(kind)
	);

const decisionOf = (kind: string) => DECISIONS.find((known) => known === kind);

/** One line per kit, newest first. */
export function remixNotices(
	notices: readonly Pick<NoticeRow, "kind" | "kitName">[]
): RemixNotice[] {
	const times = new Map<string, number>();
	for (const { kind, kitName } of notices) {
		if (kind === "remixed") {
			times.set(kitName, (times.get(kitName) ?? 0) + 1);
		}
	}
	return [...times].map(([kitName, n]) => ({ kitName, times: n }));
}

/** Newest first. */
export const numbersNotices = (
	notices: readonly (NumbersNotice & Pick<NoticeRow, "kind">)[]
): NumbersNotice[] =>
	notices
		.filter(({ kind }) => kind === "first_numbers")
		.map(({ id, kitId, kitName }) => ({ id, kitId, kitName }));

/** What a tap opens: nothing for a report they sent, whose outcome isn't theirs to know, or a kit that's gone. */
export const opensKit = ({ kind }: Pick<ReviewNotice, "kind">): boolean =>
	kind !== "report_looked_at" && kind !== "copy_taken_down";

/** Each kit's latest decision, newest first: one since changed says nothing more. */
export function reviewNotices(
	notices: readonly (Omit<ReviewNotice, "kind"> & { kind: string })[]
): ReviewNotice[] {
	const decided = new Set<string>();
	return notices.flatMap((notice) => {
		const kind = decisionOf(notice.kind);
		if (!kind || (decided.has(notice.kitId) && !APART.has(kind))) {
			return [];
		}
		if (!APART.has(kind)) {
			decided.add(notice.kitId);
		}
		return [{ ...notice, kind }];
	});
}

/** "Draft", "On the shelf"; null for a state this build doesn't know. */
function madeStateLabel(state: string): string | null {
	return Object.hasOwn(YOUR_KITS.state, state)
		? YOUR_KITS.state[state as keyof typeof YOUR_KITS.state]
		: null;
}

/** Where a made kit stands, and its numbers once it has any (#1254): the row draws them apart. */
export function madeStanding({
	numbers,
	state,
}: Pick<MadeRow, "numbers" | "state">): {
	numbers: string | null;
	state: string | null;
} {
	const { addedBand, helpedTenths } = numbers ?? {};
	return {
		numbers:
			[
				addedBand ? YOUR_KITS.numbers.added(peopleIn(addedBand)) : null,
				helpedTenths ? YOUR_KITS.numbers.helped(helpedTenths) : null,
				addedBand || helpedTenths ? YOUR_KITS.numbers.asOf : null,
			]
				.filter(Boolean)
				.join(" · ") || null,
		state: madeStateLabel(state),
	};
}

/** A made kit's numbers as figures to draw large, each over what it counts (#1254). */
export function madeStats({
	numbers,
}: Pick<MadeRow, "numbers">): { label: string; value: string }[] {
	const { addedBand, helpedTenths } = numbers ?? {};
	return [
		...(addedBand
			? [{ label: YOUR_KITS.stats.added, value: peopleIn(addedBand) }]
			: []),
		...(helpedTenths
			? [
					{
						label: YOUR_KITS.stats.helped,
						value: YOUR_KITS.stats.tenths(helpedTenths),
					},
				]
			: []),
	];
}

const GOOD_NEWS: ReadonlySet<ReviewNotice["kind"]> = new Set([
	"approved",
	"relisted",
	"update_approved",
]);

/** How a decision reads at a glance: good news gets the accent, the rest stays plain. */
export const noticeTone = ({
	kind,
}: Pick<ReviewNotice, "kind">): "good" | "plain" =>
	GOOD_NEWS.has(kind) ? "good" : "plain";

/**
 * Contacts this phone keeps for kits no longer in Your kits (#1236): removed
 * where the reply never came, removed on another phone, or taken down. Only
 * once the list has loaded, with kits on and the server saying it read every
 * install (`complete`): never while loading, switched off, or cut short.
 */
export function contactsToSweep(
	read: MineRead | undefined,
	contacts: Readonly<Record<string, DeviceContact>>
): string[] {
	if (read?.complete !== true) {
		return [];
	}
	return orphanFills(
		read.installed.map((row) => row.installId),
		contacts
	);
}
