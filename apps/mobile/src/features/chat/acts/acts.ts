import type { AppMenuItem } from "@/components/shared/app-menu";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import type { Unread } from "../chat-model";
import { COPY } from "../copy";

/** How long a mute lasts. `always`: until they turn it back on. */
export const MUTES = ["hour", "eight_hours", "week", "always"] as const;
export type MuteFor = (typeof MUTES)[number];

/** What the Xolacer does to the chat for both, and both are told. */
export type Stop = "end" | "rest";

/** What someone does with a chat. But for `Stop` and a block, only in their own list. */
export type Act =
	| MuteFor
	| Stop
	| "archive"
	/** It ends for both, for good. Nobody is told who did it. */
	| "block"
	/** Opens the rating they gave, to change it. */
	| "change_rating"
	/** Opens its Xolacer's page. */
	| "profile"
	/** Opens the stars for its Xolacer. */
	| "rate"
	| "read"
	/** Opens the report sheet, for the other person. */
	| "report"
	| "unarchive"
	/** Reads one that is unread only because they marked it so. */
	| "unmark"
	| "unmute"
	| "unread";

/** What a menu of acts is for. `reading` is a row's: inside the chat they are reading it. */
export interface ActsOn {
	archived: boolean;
	/** The thread's. */
	canBlock?: boolean;
	muted: boolean;
	/** The thread's, for a seeker: its Xolacer has a page they can open. */
	profile?: boolean;
	/** The thread's, for a seeker who can rate its Xolacer. */
	rates?: "change_rating" | "rate";
	reading?: { unread?: Unread };
	/** The thread's: who can be reported, by name. */
	reports?: string;
	/** The thread's, for its Xolacer. */
	stops?: Stop[];
}

export const archiveAct = ({ archived }: Pick<ActsOn, "archived">) =>
	archived ? "unarchive" : "archive";
export function readAct({ unread }: NonNullable<ActsOn["reading"]>) {
	if (!unread) {
		return "unread";
	}
	return unread.count ? "read" : "unmark";
}
/** The button's, which has no room to ask for how long. */
export const muteAct = ({ muted }: Pick<ActsOn, "muted">) =>
	muted ? "unmute" : "always";

/**
 * Reading waits for a connection as it does in the thread. The rest is the server's to do, a mark
 * by hand too: a read it hears of later may be from before the mark, so it wouldn't take it away.
 */
export const canDo = (act: Act, connected: boolean) =>
	connected || act === "read";

/** Each on its own, where nothing opens inside a menu: Android's, and a screen reader's. */
export function flatActs(chat: ActsOn): Act[] {
	const mutes: readonly Act[] = chat.muted ? ["unmute"] : MUTES;
	const reads: Act[] = chat.reading ? [readAct(chat.reading)] : [];
	return [
		...(chat.profile ? ["profile" as const] : []),
		...reads,
		...mutes,
		archiveAct(chat),
		...(chat.rates ? [chat.rates] : []),
		...(chat.reports === undefined ? [] : ["report" as const]),
		...(chat.canBlock ? ["block" as const] : []),
		...(chat.stops ?? []),
	];
}

const isStop = (act: Act): act is Stop => act === "end" || act === "rest";

/** For good, and for both. */
export const isDanger = (act: Act): act is "block" | "end" =>
	act === "block" || act === "end";

const LABEL: Record<Exclude<Act, "report">, string> = {
	...COPY.acts,
	...COPY.acts.whole,
};
/** `reports`: whom Report is about. */
export const labelOf = (act: Act, reports: string = COPY.someone) =>
	act === "report" ? COPY.acts.report(reports) : LABEL[act];

/** For `AppMenu`, which is Android's. The first greyed one says why. */
export const menuOf = (
	acts: Act[],
	connected: boolean,
	reports?: string
): AppMenuItem<Act>[] => {
	const first = acts.find((act) => !canDo(act, connected));
	const firstStop = acts.find(isStop);
	const against = acts.find((act) => act === "report" || act === "block");
	return acts.map((act) => ({
		danger: isDanger(act),
		description: act === first ? NEEDS_CONNECTION : undefined,
		disabled: !canDo(act, connected),
		// So that nobody who means to end the chat blocks someone.
		divider: act === against || act === firstStop,
		key: act,
		label: labelOf(act, reports),
	}));
};

/** The act buttons and menus show. A mute's button is its last choice. */
export const ACT_ICON = {
	always: { android: "notifications_off", ios: "bell.slash" },
	archive: { android: "archive", ios: "archivebox" },
	block: { android: "block", ios: "hand.raised" },
	change_rating: { android: "star", ios: "star" },
	end: { android: "cancel", ios: "xmark.circle" },
	profile: { android: "person", ios: "person.crop.circle" },
	rate: { android: "star", ios: "star" },
	read: { android: "mark_chat_read", ios: "message" },
	report: { android: "flag", ios: "flag" },
	rest: { android: "bedtime", ios: "moon.zzz" },
	unarchive: { android: "unarchive", ios: "tray.and.arrow.up" },
	unmark: { android: "mark_chat_read", ios: "message" },
	unmute: { android: "notifications", ios: "bell" },
	unread: { android: "mark_chat_unread", ios: "message.badge" },
} as const;
/** What a row's buttons are and do, to tell when they change. */
export const offered = (row: { id: string } & ActsOn & { unread?: Unread }) =>
	[row.id, readAct(row), muteAct(row)].join(" ");
/** Beside the name of a muted chat. */
export const MUTED_ICON = {
	android: "notifications_off",
	ios: "bell.slash.fill",
} as const;
export type IconAct = keyof typeof ACT_ICON;
/** Those a row's buttons can be. */
export type RowAct = Exclude<
	IconAct,
	Stop | "block" | "change_rating" | "profile" | "rate" | "report"
>;

/** The acts to a screen reader, which can't swipe a row, nor hold it. */
export const spokenActs = (acts: Act[], onAct: (act: Act) => void) => ({
	accessibilityActions: acts.map((act) => ({
		label: labelOf(act),
		name: act,
	})),
	onAccessibilityAction: ({
		nativeEvent,
	}: {
		nativeEvent: { actionName: string };
	}) => {
		const act = acts.find((name) => name === nativeEvent.actionName);
		if (act) {
			onAct(act);
		}
	},
});
