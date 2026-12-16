import { createContext, type ReactNode, use } from "react";
import type {
	AppLockMessage,
	AppLockStatus,
} from "@/features/app-lock/app-lock-types";
import { useAppLockData } from "@/features/app-lock/use-app-lock";

export type AppLock = {
	state: {
		status: AppLockStatus;
		/** Turned on, locked or not. */
		on: boolean;
		/** The cover is up over the whole signed-in app. */
		covered: boolean;
		/** A system prompt is on screen. */
		unlocking: boolean;
		message: AppLockMessage | null;
		/** The phone has a biometric or a passcode; null while it's checked. */
		available: boolean | null;
	};
	actions: {
		/** The lock screen's Unlock button. */
		unlock: () => void;
		enable: () => void;
		/** Asks for Face ID or the passcode first; stays on unless that succeeds. */
		disable: () => void;
	};
};

const AppLockContext = createContext<AppLock | null>(null);

export function AppLockProvider({
	value,
	children,
}: {
	value: AppLock;
	children: ReactNode;
}) {
	return <AppLockContext value={value}>{children}</AppLockContext>;
}

function AccountLock({
	userId,
	children,
}: {
	userId: string;
	children: ReactNode;
}) {
	return (
		<AppLockProvider value={useAppLockData(userId)}>{children}</AppLockProvider>
	);
}

const ignore = () => undefined;

/** Between Clerk and Convex during a sign-out: no account to read, so stay covered. */
const NO_ACCOUNT: AppLock = {
	actions: { disable: ignore, enable: ignore, unlock: ignore },
	state: {
		available: null,
		covered: true,
		message: null,
		on: false,
		status: "loading",
		unlocking: false,
	},
};

/**
 * The app lock for the signed-in app. Keyed by account, so switching accounts starts
 * from that account's own setting, locked.
 */
export function AppLockData({
	userId,
	children,
}: {
	userId: string | null | undefined;
	children: ReactNode;
}) {
	if (!userId) {
		return <AppLockProvider value={NO_ACCOUNT}>{children}</AppLockProvider>;
	}
	return (
		<AccountLock key={userId} userId={userId}>
			{children}
		</AccountLock>
	);
}

export function useAppLock(): AppLock {
	const value = use(AppLockContext);
	if (!value) {
		throw new Error("useAppLock needs an AppLockProvider above it");
	}
	return value;
}
