import { createContext, type ReactNode, use } from "react";
import type { LockTimeout } from "@/features/app-lock/app-lock-setting";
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
		/** How long it may stay in the background before it locks again. */
		timeout: LockTimeout;
	};
	actions: {
		/** The lock screen's Unlock button. */
		unlock: () => void;
		enable: () => void;
		/** Crisis help opened or closed on the lock: while open, nothing prompts by itself. */
		help: (open: boolean) => void;
		/** Asks for Face ID or the passcode first; stays on unless that succeeds. */
		disable: () => void;
		/** Never asks for Face ID or the passcode. */
		pickTimeout: (timeout: LockTimeout) => void;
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

/**
 * The app lock for the signed-in app. One provider for every account, so a sign-out never
 * remounts the app beneath it; a different account starts the lock over, from that
 * account's own setting, locked.
 */
export function AppLockData({
	userId,
	children,
}: {
	userId: string | null | undefined;
	children: ReactNode;
}) {
	return (
		<AppLockProvider value={useAppLockData(userId ?? null)}>
			{children}
		</AppLockProvider>
	);
}

export function useAppLock(): AppLock {
	const value = use(AppLockContext);
	if (!value) {
		throw new Error("useAppLock needs an AppLockProvider above it");
	}
	return value;
}
