/** Tap handling. The listener misses the cold-start launch tap, so
 * `getLastNotificationResponse()` is read first and deduped. */
import {
	chatNotificationRoute,
	isChatNotificationType,
} from "@xolace/backend/convex/lib/chatNotifications";
import type { Waits } from "@/lib/connect-notice";
import { isHeldRoute } from "@/lib/held-routes";
import { isPieceNotice } from "@/lib/notification-suppression";
import { isHelpOpen } from "@/lib/open-help";
import {
	isOpen,
	isSame,
	type Named,
	type OpenScreens,
	type SheetToClose,
	sheetsOnTap,
} from "@/lib/sheets-on-tap";

export interface TapResponse {
	notification: {
		date: number;
		request: {
			identifier: string;
			content: { body?: string | null; data?: Record<string, unknown> | null };
		};
	};
}

export interface TapSource<R extends TapResponse = TapResponse> {
	clear: () => void;
	getLast: () => R | null;
	subscribe: (listener: (response: R) => void) => { remove: () => void };
}

export function subscribeToNotificationTaps<R extends TapResponse>(
	source: TapSource<R>,
	onTap: (response: R) => void
): () => void {
	const launch = source.getLast();
	// By its date too: a chat push's identifier is what it is about, so a later one can have the same.
	const isLaunch = ({ notification: { date, request } }: R) =>
		launch?.notification.date === date &&
		launch.notification.request.identifier === request.identifier;

	// The native cache holds the most recent response, warm taps included, and is
	// replayed to the next subscriber (every `(protected)` remount). Clear it once acted on.
	const consume = (response: R) => {
		source.clear();
		onTap(response);
	};

	const subscription = source.subscribe((response) => {
		if (isLaunch(response)) {
			return;
		}
		consume(response);
	});

	if (launch) {
		consume(launch);
	}

	return () => subscription.remove();
}

/**
 * A piece's notice, opened (#1011): `from` and `notice` let the composer
 * count it; `piece` opens the thread at it (#1005).
 */
// biome-ignore lint/style/useConsistentTypeDefinitions: goes into an Href's params, which need an index signature an interface lacks.
type PieceNoticeParams = {
	from: "push";
	notice: "ready" | "failed";
	piece?: string;
};

export type TapNavigation =
	| {
			action: "dismissTo" | "navigate";
			href:
				| ReturnType<typeof chatNotificationRoute>
				| "/connect"
				| { params: { requests: string }; pathname: "/connect" }
				| {
						params: { requestId: string };
						pathname: "/chat/request/[requestId]";
				  }
				| "/(protected)/achievements"
				| "/(protected)/letters"
				| "/(protected)/kits"
				| {
						pathname: "/settings/gifts";
						params: { show: "given"; t: string };
				  }
				| {
						pathname: "/pieces/compose";
						params: PieceNoticeParams;
				  }
				| { params: { kept: string }; pathname: "/reflect" };
	  }
	| { action: "home" }
	| {
			action: "navigate" | "push";
			href:
				| "/(protected)/quotes"
				| {
						pathname: "/(protected)/quotes";
						params: { quote: string };
				  }
				| "/(protected)/kindling"
				| "/profile/insights"
				| {
						pathname: "/(protected)/check-in";
						params: { cardId: string; from: "push" };
				  }
				| {
						pathname: "/letters/read/[id]";
						params: { id: string; from: "push" };
				  };
	  };

export interface NotificationTapPlan {
	banner?: { content: string; notificationId: string };
	/** The sheets to close first, only ever with a `navigation`. */
	closes?: readonly SheetToClose[];
	logId?: string;
	navigation?: TapNavigation;
	/** The tap left them where they were, and this is there for them in Connect. */
	waits?: Waits;
}

const HOME: TapNavigation = { action: "home" };

const LETTER_FOR_YOU = "letter_for_you";
const LETTER_SENT_TYPES: ReadonlySet<unknown> = new Set([
	"letter_received",
	"letter_acknowledged",
]);

/** The team decided on a kit of theirs (#1244): opens Your kits, where it says what. */
const KIT_NEWS = "kit_news";

/** The giver's gift was claimed (#1032): opens "Gifts you've given". */
const GIFT_CLAIMED = "gift_claimed";

const REFLECT = "/reflect";

type Href = Extract<
	TapNavigation,
	{ action: "dismissTo" | "navigate" }
>["href"];
type ChatType = Parameters<typeof chatNotificationRoute>[0];

const OPENS_CHAT: ReadonlySet<ChatType> = new Set([
	"chat_accepted",
	"chat_announcement",
	"chat_message",
	"chat_picked_back_up",
]);

/** What is in Connect for them, for those that can lead there. */
const WAITS: Partial<Record<ChatType, Waits>> = {
	chat_accepted: "answer",
	chat_declined: "answer",
	chat_expired: "news",
	chat_request: "request",
};

/** Only Chat v1's pushes name a `requestId`. The older ones have it as `conversationId`. */
function chatHref(
	type: ChatType,
	data: Record<string, unknown>,
	tappedAt: number
): Href | undefined {
	const idIn = (key: string) =>
		typeof data[key] === "string" ? data[key] : "";
	const conversationId = idIn("conversationId");
	const requestId = idIn("requestId");
	if (requestId && type === "chat_request") {
		return { params: { requestId }, pathname: "/chat/request/[requestId]" };
	}
	if (requestId && !OPENS_CHAT.has(type)) {
		// What became of it is over the chats.
		return { params: { requests: String(tappedAt) }, pathname: "/connect" };
	}
	if (conversationId || !OPENS_CHAT.has(type)) {
		return chatNotificationRoute(type, conversationId, tappedAt);
	}
	// It names no chat: the new one is first in the list.
	return type === "chat_accepted" ? "/connect" : undefined;
}

/** Where it leads, by the name its route has in `SHEETS_ON_TAP`. */
function screenOf(navigation: TapNavigation): Named | undefined {
	if (navigation.action === "home") {
		return;
	}
	const { href } = navigation;
	const { params, pathname } =
		typeof href === "string" ? { params: undefined, pathname: href } : href;
	return { name: pathname.replace("/(protected)", "").slice(1), params };
}

/**
 * Where a tap leads, and what it closes on the way. `root` is the app's navigation state, which
 * says what is open beneath `pathname`.
 */
export function notificationTapPlan(
	data: Record<string, unknown> | null | undefined,
	body: string | null | undefined,
	tappedAt: number,
	pathname: string,
	root?: OpenScreens
): NotificationTapPlan {
	const plan = whereItLeads(data, body, tappedAt, pathname, root);
	const { navigation } = plan;
	if (!navigation) {
		return plan;
	}
	const to = screenOf(navigation);
	const { closes, front } = sheetsOnTap(root, to);
	// `push` puts a second copy over the letter it is about.
	const there = navigation.action === "push" && isSame(front, to);
	return {
		...plan,
		...(closes.length > 0 && { closes }),
		...(there && { navigation: { ...navigation, action: "navigate" } }),
	};
}

function whereItLeads(
	data: Record<string, unknown> | null | undefined,
	body: string | null | undefined,
	tappedAt: number,
	pathname: string,
	root: OpenScreens | undefined
): NotificationTapPlan {
	const plan: NotificationTapPlan = {};
	const { front, keeps, stays } = sheetsOnTap(root);
	/** Crisis help drawn inside a page. */
	const help = isHelpOpen();
	const heldHere = !root && isHeldRoute(pathname);
	/** That, a held screen or a sheet that stays: the tap takes nothing away here. */
	const held = help || keeps || heldHere;
	/** A tap that only opens the app takes them nowhere from here. */
	const settled = held || [pathname, `/${front?.name}`].includes(REFLECT);

	const logId = typeof data?.logId === "string" ? data.logId : undefined;
	if (logId && data?.type !== "achievement") {
		plan.logId = logId;
	}

	const type = data?.type;
	if (data && isChatNotificationType(type)) {
		const href = chatHref(type, data, tappedAt);
		if (href) {
			const path = typeof href === "string" ? href : href.pathname;
			const toChats = path === "/connect";
			// Connect is a tab, at the bottom of the stack: `dismissTo` takes away what is over it, and
			// `navigate` opens a second set of tabs, which iOS has no way back from. So over what must
			// stay the tap goes nowhere. A chat may go: it keeps its words, and is in the list that opens.
			const goesNowhere = toChats && (help || stays || heldHere);
			if (goesNowhere) {
				plan.waits = WAITS[type];
			} else {
				plan.navigation = { action: toChats ? "dismissTo" : "navigate", href };
			}
		}
	} else if (data?.screen === "quotes") {
		const quote = typeof data.quoteId === "string" ? data.quoteId : "";
		plan.navigation = {
			action: "push",
			href: quote
				? { params: { quote }, pathname: "/(protected)/quotes" }
				: "/(protected)/quotes",
		};
	} else if (data?.type === "domain_unlock" && !held) {
		plan.navigation = { action: "push", href: "/profile/insights" };
	} else if (data?.type === LETTER_FOR_YOU) {
		const letterId = typeof data.letterId === "string" ? data.letterId : "";
		if (letterId) {
			plan.navigation = {
				action: "push",
				href: {
					params: { from: "push", id: letterId },
					pathname: "/letters/read/[id]",
				},
			};
		}
	} else if (LETTER_SENT_TYPES.has(data?.type)) {
		plan.navigation = { action: "navigate", href: "/(protected)/letters" };
	} else if (data?.type === KIT_NEWS) {
		plan.navigation = { action: "navigate", href: "/(protected)/kits" };
	} else if (data?.type === GIFT_CLAIMED) {
		// Give a gift, scrolled to "Gifts you've given", where it says Claimed.
		// `t` is new on each tap, so a screen already open follows again.
		plan.navigation = {
			action: "navigate",
			href: {
				params: { show: "given", t: String(tappedAt) },
				pathname: "/settings/gifts",
			},
		};
	} else if (isPieceNotice(data)) {
		// The thread, with the piece at the top (#1005); nothing plays by itself.
		const piece = typeof data?.pieceId === "string" ? data.pieceId : "";
		const notice = data?.type === "piece_failed" ? "failed" : "ready";
		plan.navigation = {
			action: "navigate",
			href: {
				params: { from: "push", notice, ...(piece && { piece }) },
				pathname: "/pieces/compose",
			},
		};
	} else if (data?.type === "kindling_ready") {
		plan.navigation = { action: "push", href: "/(protected)/kindling" };
	} else if (data?.type === "achievement") {
		plan.navigation = { action: "navigate", href: "/(protected)/achievements" };
	} else if (
		data?.type === "gentle_return" &&
		typeof data.cardId === "string" &&
		data.cardId &&
		!settled
	) {
		// An event check-in's push (#1249) opens its card's check-in; older
		// builds land on Today, where the card waits.
		plan.navigation = {
			action: "push",
			href: {
				params: { cardId: data.cardId, from: "push" },
				pathname: "/(protected)/check-in",
			},
		};
	} else if (
		data?.type === "gentle_return" &&
		typeof data.keptId === "string" &&
		data.keptId &&
		!held
	) {
		// The reminder of the question they kept (#1393). Reflect asks it, never over
		// words already there. One already open is gone back to, not opened twice.
		const open = pathname === REFLECT || isOpen(root, "reflect");
		plan.navigation = {
			action: open ? "dismissTo" : "navigate",
			href: { params: { kept: data.keptId }, pathname: REFLECT },
		};
	} else if (
		(data?.type === "gentle_return" ||
			data?.type === "pattern_nudge" ||
			data?.type === "milestone" ||
			data?.type === "streak_milestone") &&
		!settled
	) {
		plan.navigation = HOME;
	}

	const opensElsewhere = plan.navigation && plan.navigation !== HOME;
	if (logId && body && !opensElsewhere) {
		plan.banner = { content: body, notificationId: logId };
	}

	return plan;
}
