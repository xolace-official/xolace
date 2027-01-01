import { useAuth } from "@clerk/expo";
import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useAppStore } from "@/store/store";
import type { FirstRun } from "./first-run-data";
import { useSignIn } from "./use-sign-in";

export function useFirstRun(ready: boolean): FirstRun {
	const introSeen = useAppStore((s) => s.introSeen);
	const setIntroSeen = useAppStore((s) => s.setIntroSeen);
	const seatHeld = useAppStore((s) => s.seatHeld);
	const { isSignedIn } = useAuth();
	const posthog = usePostHog();
	const [start] = useState<FirstRun["state"]["start"]>(
		introSeen ? "seat" : "landing"
	);
	const reduced = useEffectiveReducedMotion();
	const { signIn, release } = useSignIn();
	return {
		actions: {
			leaveLanding: () => {
				posthog.capture("onboarding_completed");
				setIntroSeen(true);
			},
			seated: release,
			signIn,
		},
		state: {
			ready,
			reduced,
			sessionHeld: seatHeld && !!isSignedIn,
			start,
		},
	};
}
