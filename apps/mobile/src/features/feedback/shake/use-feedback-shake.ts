import { useConvexAuth } from "convex/react";
import { usePathname } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useEffectEvent } from "react";
import { DevSettings, Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import { useFullContext } from "@/lib/convex/use-full-context";
import { trackTrayOpened } from "@/lib/feedback-analytics";
import { sendRoute } from "@/lib/navigation-gate";
import { useAppStore } from "@/store/store";
import { FEEDBACK_COPY } from "../copy";
import { shakeTipDue } from "./shake-tip";
import { useShakeToOpen } from "./use-shake-to-open";

function useOpenFeedback() {
	const posthog = usePostHog();
	const pathname = usePathname();
	return (source: "shake" | "dev_menu") => {
		trackTrayOpened(posthog, pathname, source);
		sendRoute({
			action: "push",
			href: { params: { from: pathname }, pathname: "/feedback" },
		});
	};
}

export function useFeedbackShake({ enabled }: { enabled: boolean }) {
	const open = useOpenFeedback();
	useShakeToOpen({ enabled, onShake: () => open("shake") });
}

export function useShakeHint(eligible: boolean) {
	const shakeHintSeen = useAppStore((s) => s.shakeHintSeen);
	const setShakeHintSeen = useAppStore((s) => s.setShakeHintSeen);
	const { isAuthenticated } = useConvexAuth();
	const accountPending = useAppStore((s) => s.accountPending);
	const context = useFullContext(
		!isAuthenticated || accountPending || shakeHintSeen
	);
	const due = shakeTipDue(
		context && {
			intakeVersion: context.intake?.intakeVersion,
			onboarded: context.profile.onboardingComplete,
			sessionCount: context.profile.sessionCount,
		}
	);

	// biome-ignore lint/plugin/no-unreasoned-effect: shows the one-time shake tip toast once it's due, and records it in the app store.
	useEffect(() => {
		if (!(eligible && due) || shakeHintSeen) {
			return;
		}
		toast(FEEDBACK_COPY.shakeHint);
		setShakeHintSeen(true);
	}, [eligible, due, shakeHintSeen, setShakeHintSeen]);
}

// The dev menu can't drop an item, and the host remounts with each sign-in, so the item is
// added once for the app's life and calls whichever host is mounted now.
let devMenuAdded = false;
let openFromDevMenu: (() => void) | null = null;

/** Dev-only fallback so the sheet opens without shaking a simulator. */
export function useDevMenuTrigger() {
	const open = useOpenFeedback();
	const openFromMenu = useEffectEvent(() => open("dev_menu"));
	// biome-ignore lint/plugin/no-unreasoned-effect: points the dev menu's Send Feedback item (DevSettings) at this host while mounted.
	useEffect(() => {
		if (!__DEV__ || Platform.OS === "web") {
			return;
		}
		const mine = () => openFromMenu();
		openFromDevMenu = mine;
		if (!devMenuAdded) {
			devMenuAdded = true;
			DevSettings.addMenuItem("💬 Send Feedback", () => openFromDevMenu?.());
		}
		return () => {
			if (openFromDevMenu === mine) {
				openFromDevMenu = null;
			}
		};
	}, []);
}
