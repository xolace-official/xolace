import { createContext, type ReactNode, use } from "react";
import type {
	ChatPreviews,
	Reach,
} from "@/features/settings/notifications/copy";
import type {
	DailyQuote,
	DailyQuoteSlot,
	Quiet,
} from "@/features/settings/notifications/notifications-model";
import { useNotifications } from "@/features/settings/notifications/use-notifications";
import type { ComposedSwitch } from "@/lib/convex/use-push-switch";

export interface ReachMeOn {
	value: string;
}

export interface Notifications {
	actions: {
		setReminders: (on: boolean) => void;
		setChat: (on: boolean) => void;
		setChatPreviews: (previews: ChatPreviews) => void;
		setDailyQuote: (on: boolean) => void;
		setDailyQuoteSlot: (slot: DailyQuoteSlot) => void;
		setGifts: (on: boolean) => void;
		setLetters: (on: boolean) => void;
		setPieces: (on: boolean) => void;
		setReach: (reach: Reach) => void;
		setQuiet: (on: boolean) => void;
		setQuietHour: (end: "after" | "before", hour: number) => void;
		openReachMeOn: () => void;
		openSettings: () => void;
		closeAlert: () => void;
	};
	state: {
		loading: boolean;
		blocked: boolean;
		reminders: boolean;
		chat: boolean;
		/** Null where there is nothing to choose: they aren't offered, or chat's pushes are off. */
		chatPreviews: ChatPreviews | null;
		/** Greys the choices: there is no connection, and none still being saved to take back. */
		chatPreviewsLocked: boolean;
		/** Why they can't choose now. */
		chatPreviewsNeed?: string;
		/** Under the choices: only for those with the app lock on. */
		chatPreviewsNote: string | null;
		dailyQuote: DailyQuote;
		gifts: boolean | null;
		letters: boolean | null;
		pieces: boolean | null;
		reach: Reach;
		quiet: Quiet | null;
		reachMeOn: ReachMeOn | null;
		alertOpen: boolean;
	};
}

const NotificationsContext = createContext<Notifications | null>(null);

export function NotificationsProvider({
	value,
	children,
}: {
	value: Notifications;
	children: ReactNode;
}) {
	return <NotificationsContext value={value}>{children}</NotificationsContext>;
}

export function NotificationsData({
	appLockOn,
	reachMeOn,
	gifts,
	letters,
	pieces,
	children,
}: {
	appLockOn: boolean;
	reachMeOn: ReachMeOn | null;
	gifts: ComposedSwitch;
	letters: ComposedSwitch;
	pieces: ComposedSwitch;
	children: ReactNode;
}) {
	return (
		<NotificationsProvider
			value={useNotifications(reachMeOn, { gifts, letters, pieces }, appLockOn)}
		>
			{children}
		</NotificationsProvider>
	);
}

export function useNotificationsScreen(): Notifications {
	const value = use(NotificationsContext);
	if (!value) {
		throw new Error(
			"useNotificationsScreen needs a NotificationsProvider above it"
		);
	}
	return value;
}
