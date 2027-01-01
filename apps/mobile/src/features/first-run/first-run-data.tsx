import { createContext, type ReactNode, use } from "react";
import type { StoryScene } from "./story/use-story-scene";
import { useFirstRun } from "./use-first-run";
import type { AuthProvider, SignInOutcome } from "./use-sign-in";

export interface FirstRun {
	actions: {
		/** The first step past the landing, by any way off it. */
		leaveLanding: () => void;
		signIn: (provider: AuthProvider) => Promise<SignInOutcome>;
		seated: () => void;
	};
	state: {
		start: "landing" | "story" | "seat";
		/** Nothing plays until this, so the opening isn't spent under the launch cover. */
		ready: boolean;
		reduced: boolean;
		sessionHeld: boolean;
		scene?: StoryScene;
	};
}

const FirstRunContext = createContext<FirstRun | null>(null);

export function FirstRunProvider({
	value,
	children,
}: {
	value: FirstRun;
	children: ReactNode;
}) {
	return <FirstRunContext value={value}>{children}</FirstRunContext>;
}

export function FirstRunData({
	children,
	ready,
}: {
	children: ReactNode;
	ready: boolean;
}) {
	return (
		<FirstRunProvider value={useFirstRun(ready)}>{children}</FirstRunProvider>
	);
}

export function useFirstRunContext(): FirstRun {
	const value = use(FirstRunContext);
	if (!value) {
		throw new Error("useFirstRunContext needs a FirstRunProvider above it");
	}
	return value;
}
