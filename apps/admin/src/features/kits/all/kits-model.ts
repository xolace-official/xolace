import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { makerLine } from "../shelf-model";

/** The Kits list and a kit's page, as `admin.kits` sends them (#1244). */
export type KitRow = FunctionReturnType<
	typeof api.admin.kits.list
>["kits"][number];
export type StaffKit = NonNullable<
	FunctionReturnType<typeof api.admin.kits.get>
>;

/** A team or partner kit: an admin entered it, so an admin changes and withdraws it (#1246). */
export const isEntered = ({ maker }: Pick<StaffKit, "maker">) =>
	(maker.type === "team" || maker.type === "partner") && !maker.profileId;

/** Whether there's anything to take back: a kit on the shelf, or one in the queue. */
export const canWithdraw = (kit: StaffKit) =>
	isEntered(kit) &&
	(kit.shelf === "listed" ||
		(kit.shelf === "none" &&
			kit.reviews.some(({ state }) => state === "waiting")));

/** A new version of a delisted kit is what puts it back (#1247); taken down, it stays as it is. */
export const canChange = (kit: StaffKit) =>
	isEntered(kit) && ["delisted", "listed", "none"].includes(kit.shelf);

/** Anything anyone else has had can be taken down, once, and never by who made or entered it (#1248). */
export const canTakeDown = ({ own, shelf }: StaffKit) =>
	!own && shelf !== "taken_down";

/** The items to take down one of, newest name first, but those already gone. */
export function itemsOf(
	versions: readonly Pick<StaffKit["versions"][number], "items">[]
): { itemKey: string; name: string }[] {
	const items = new Map<string, string>();
	for (const { itemKey, name, takenDown } of versions.flatMap(
		(version) => version.items
	)) {
		if (!(takenDown || items.has(itemKey))) {
			items.set(itemKey, name);
		}
	}
	return [...items].map(([itemKey, name]) => ({ itemKey, name }));
}

/** The report to decide before anything else about the kit (#1247). */
export const openReport = ({ reports }: StaffKit) =>
	reports.find(({ state }) => state === "open");

/** Where a kit stands, by the state its maker sees too (`kits/mine.ts`). */
const STATE: Record<string, string> = {
	appeal: "Appeal in review",
	changes_asked: "Changes asked for",
	delisted: "Delisted",
	in_review: "In review",
	link_only: "Shared by link",
	listed: "On the shelf",
	none: "Shared no more",
	rejected: "Rejected",
	taken_back: "Taken back from review",
	taken_down: "Taken down",
	update_in_review: "On the shelf, new version in review",
	withdrawn: "Withdrawn",
};

export const stateLabel = (state: string) => STATE[state] ?? state;

/** As many as `admin.kits.get` sends. */
const TAKEN_BACK_SENT = 50;

export function takenBackLabel(times: number, entered: boolean): string {
	const what = entered ? "Called off by an admin" : "Taken back by its maker";
	return times === 1
		? `${what} once`
		: `${what} ${times}${times === TAKEN_BACK_SENT ? " or more" : ""} times`;
}

/** From here up the people are rounded to the nearest 10, and below it a band. */
const BANDS_END = 50;
const people = (band: number) =>
	band > BANDS_END ? `About ${band}` : `${band}+`;

/** The numbers its maker sees, in the app's words. */
export function shownNumbers(shown: StaffKit["stats"]["shown"]): string[] {
	const { addedBand, helpedTenths, remixedBand } = shown ?? {};
	return [
		addedBand
			? `${people(addedBand)} people have added it`
			: "Fewer than 5 people have added it so far",
		...(helpedTenths
			? [`About ${helpedTenths} in 10 who tried it say it helped`]
			: []),
		...(remixedBand ? [`Remixed by ${people(remixedBand).toLowerCase()}`] : []),
	];
}

const SPACES = /\s+/;

/** The kits whose name or maker holds every word typed, or of those only paused makers' (#1248). */
export function kitsMatching(
	kits: readonly KitRow[],
	typed: string,
	pausedOnly = false
): KitRow[] {
	const words = typed.toLowerCase().split(SPACES).filter(Boolean);
	return kits.filter((kit) => {
		if (pausedOnly && !kit.paused) {
			return false;
		}
		const text = `${kit.name} ${makerLine(kit)}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
