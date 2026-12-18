import { usePathname } from "expo-router";
import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { useOffline } from "@/lib/connection/use-connection";
import { useOfflineMessageClaimed } from "@/lib/connection/use-offline-claim";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { OFFLINE_BANNER } from "./copy";
import { bannerStart, bannerVisible, nextBanner } from "./offline-banner-model";
import { OfflineStrip } from "./offline-strip";
import { useAppActive, useScreenReaderOn } from "./use-banner-device";

/** "You're offline." over the main screens, following the device's internet only. */
export function OfflineBannerHost({
	isPresented,
}: {
	isPresented: (pathname: string) => boolean;
}) {
	const offline = useOffline();
	const claimed = useOfflineMessageClaimed();
	const covered = isPresented(usePathname());
	const active = useAppActive();
	const listening = useScreenReaderOn();
	const reduced = useEffectiveReducedMotion();
	const bannerState = useRef(bannerStart);

	// biome-ignore lint/plugin/no-unreasoned-effect: announces banner changes to the screen reader (AccessibilityInfo).
	useEffect(() => {
		const step = nextBanner(bannerState.current, {
			active,
			claimed,
			covered,
			listening,
			offline,
		});
		bannerState.current = step.state;
		if (step.announce !== null) {
			announce(OFFLINE_BANNER.announce[step.announce], { queue: true });
		}
	}, [active, claimed, covered, listening, offline]);

	return bannerVisible({ active, claimed, covered, listening, offline }) ? (
		<OfflineStrip reduced={reduced} />
	) : null;
}
