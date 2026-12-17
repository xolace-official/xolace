import type { api } from "@xolace/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Reach } from "@/lib/connection/connection-model";

export type ChannelEntry = FunctionReturnType<
	typeof api.outreach.reachMe.listChannels
>[number];

export type Channel = ChannelEntry["channel"];

const UNREACHABLE_NOTICE = {
	cant_reach: {
		icon: { android: "cloud_off", ios: "icloud.slash" },
		line: "Can't reach Xolace right now. Changes wait until it's back.",
	},
	offline: {
		icon: { android: "wifi_off", ios: "wifi.slash" },
		line: "You're offline. Changes wait until the connection is back.",
	},
} as const;

/** The sheet's notice: "offline" only when the device is, else Xolace can't be reached. */
export const unreachableNotice = (reach: Exclude<Reach, "reachable">) =>
	UNREACHABLE_NOTICE[reach];

export type OrderMark = "first" | "try_first" | null;

export const CHANNEL_NAME: Record<Channel, string> = {
	push: "Notifications",
	telegram: "Telegram",
};

export function sheetOrder(entries: readonly ChannelEntry[]): ChannelEntry[] {
	return [
		...entries.filter((e) => e.channel === "telegram"),
		...entries.filter((e) => e.channel !== "telegram"),
	];
}

export function reachRowValue(
	entries: readonly ChannelEntry[] | undefined
): string {
	const first = entries?.find((e) => e.isFirst);
	return CHANNEL_NAME[
		first?.channel === "telegram" && first.status === "linked"
			? "telegram"
			: "push"
	];
}

export type TelegramAction =
	| "link"
	| "link_again"
	| "pause"
	| "resume"
	| "unlink"
	| "get_plus";

export interface TelegramCardView {
	actions: TelegramAction[];
	description?: string;
	kind: "not_linked" | "linked" | "paused" | "needs_plus" | "disconnected";
	plusBadge?: true;
	statusLine?: string;
	warning?: string;
}

type RevokedReason = NonNullable<ChannelEntry["revokedReason"]>;

const DISCONNECTED_WARNING: Partial<Record<RevokedReason, string>> = {
	blocked: "Telegram disconnected: the bot was blocked.",
	relinked: "Telegram disconnected: this chat was linked to another account.",
	unreachable: "Telegram disconnected: Xolace couldn't reach this chat.",
	user_telegram: "Telegram disconnected: you sent /stop.",
};

const NOT_LINKED: TelegramCardView = {
	actions: ["link"],
	description:
		"Get check-ins as a Telegram message. Answer with a tap, or just write back.",
	kind: "not_linked",
};

const SWITCHED_OFF_DESCRIPTION =
	"Telegram check-ins are off for now. Check-ins come as notifications.";

function withHandle(label: string, handle: string | undefined): string {
	return handle ? `${label} · @${handle}` : label;
}

function unlinkedCard(
	entry: ChannelEntry,
	view: TelegramCardView
): TelegramCardView {
	return entry.available
		? view
		: { ...view, actions: [], description: SWITCHED_OFF_DESCRIPTION };
}

export function telegramCard(entry: ChannelEntry): TelegramCardView {
	switch (entry.status) {
		case "linked":
			return {
				actions: ["pause", "unlink"],
				kind: "linked",
				statusLine: withHandle("Linked", entry.displayHandle),
				...(!entry.available && {
					description:
						"Telegram check-ins are off for now. Your link is kept; check-ins come as notifications.",
				}),
			};
		case "paused":
			return {
				actions: ["resume", "unlink"],
				kind: "paused",
				statusLine: withHandle("Paused", entry.displayHandle),
			};
		case "needs_plus":
			return {
				actions: entry.linked ? ["get_plus", "unlink"] : ["get_plus"],
				description: entry.linked
					? "Telegram is now part of Xolace+. Your link is kept; check-ins come as notifications until you're on Xolace+."
					: "Telegram check-ins are part of Xolace+.",
				kind: "needs_plus",
				plusBadge: true,
			};
		case "disconnected": {
			const warning =
				entry.revokedReason && DISCONNECTED_WARNING[entry.revokedReason];
			return unlinkedCard(
				entry,
				warning
					? { actions: ["link_again"], kind: "disconnected", warning }
					: NOT_LINKED
			);
		}
		default:
			return unlinkedCard(entry, NOT_LINKED);
	}
}

export function orderMark(entry: ChannelEntry): OrderMark {
	if (entry.isFirst) {
		return "first";
	}
	return entry.status === "linked" && entry.available ? "try_first" : null;
}
