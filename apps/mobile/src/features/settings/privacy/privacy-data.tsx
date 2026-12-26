import { createContext, type ReactNode, use } from "react";
import type { Retention, SheetKind } from "@/features/settings/privacy/copy";
import type { PastRetention } from "@/features/settings/privacy/privacy-model";
import { usePrivacy } from "@/features/settings/privacy/use-privacy";
import type { ComposedSwitch } from "@/lib/convex/use-push-switch";
import type { LockTimeout } from "@/lib/lock-timeouts";

/** The app lock on this phone (#1137), composed by the route; `available` is null while it's checked. */
export interface AppLockSwitch {
	available: boolean | null;
	on: boolean;
	/** Never asks: this screen is only reachable unlocked (#1138). */
	pickTimeout: (timeout: LockTimeout) => void;
	/** Off asks for Face ID or the passcode first. */
	set: (on: boolean) => void;
	/** Kept while it's off: turning it on again starts from it. */
	timeout: LockTimeout;
}

/** Chat's read receipts, composed by the route; null while they have no chat to set. */
export type ReadReceiptsSwitch = {
	/** Being saved, or Xolace can't be reached. */
	disabled: boolean;
	/** Why it is greyed, when it needs the server. */
	needs?: string;
	on: boolean;
	set: (on: boolean) => void;
} | null;

export interface Privacy {
	actions: {
		setAppLock: (on: boolean) => void;
		pickAppLockTimeout: (timeout: LockTimeout) => void;
		setMemory: (on: boolean) => void;
		openRemember: () => void;
		/** Whether Xolace offers something from their kits unasked (#1251). */
		setSuggestFromKits: (on: boolean) => void;
		setShare: (on: boolean) => void;
		setReadReceipts: (on: boolean) => void;
		setReceiveLetters: (on: boolean) => void;
		pickRetention: (retention: Retention) => void;
		cancelRetention: () => void;
		confirmRetention: () => void;
		openCopy: () => void;
		openPolicy: () => void;
		closePolicy: () => void;
		openDelete: (kind: SheetKind) => void;
	};
	state: {
		loading: boolean;
		appLock: {
			on: boolean;
			available: boolean | null;
			timeout: LockTimeout;
		};
		/** They hold an installed kit, kits on or off: the memory note says kits stay with it off. */
		holdsKits: boolean;
		memory: boolean;
		/** Guesses waiting on What Xolace remembers (#1080); undefined while it loads. */
		guessesToCheck: number | undefined;
		share: boolean;
		suggest: boolean;
		readReceipts: { disabled: boolean; needs?: string; on: boolean } | null;
		receiveLetters: boolean | null;
		retention: Retention;
		pending: Retention | null;
		past: PastRetention | null;
		applying: boolean;
		policyOpen: boolean;
	};
}

const PrivacyContext = createContext<Privacy | null>(null);

export function PrivacyProvider({
	value,
	children,
}: {
	value: Privacy;
	children: ReactNode;
}) {
	return <PrivacyContext value={value}>{children}</PrivacyContext>;
}

export function PrivacyData({
	letters,
	appLock,
	readReceipts,
	children,
}: {
	letters: ComposedSwitch;
	appLock: AppLockSwitch;
	readReceipts: ReadReceiptsSwitch;
	children: ReactNode;
}) {
	return (
		<PrivacyProvider value={usePrivacy(letters, appLock, readReceipts)}>
			{children}
		</PrivacyProvider>
	);
}

export function usePrivacyScreen(): Privacy {
	const value = use(PrivacyContext);
	if (!value) {
		throw new Error("usePrivacyScreen needs a PrivacyProvider above it");
	}
	return value;
}
