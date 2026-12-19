import { getInstallReferrerAsync } from "expo-application";
import { usePathname } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { sendRoute } from "@/lib/navigation-gate";
import {
	awaitsReferrer,
	keepReferrerGift,
	referrerUnread,
	setCanClaim,
	takePendingGift,
	usePendingGiftState,
} from "./pending-gift";

interface Props {
	/** Is a sheet or modal up? The claim sheet waits for it to close. */
	isPresented: (pathname: string) => boolean;
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

/**
 * Mounted while someone signed in and onboarded can claim (#1027). While it
 * is, gift links open the claim sheet directly (`+native-intent`). When it
 * mounts, after sign-in, signup and onboarding, it opens the claim sheet for
 * a code kept while no one could claim, or else "Have a gift code?" once
 * after onboarding. On Android it first reads Play's install referrer, once
 * per install, for a gift page's `gift_<code>`.
 */
export function GiftLinkHost({ isPresented, uncovered }: Props) {
	const pathname = usePathname();
	const { code, promptDue, referrerRead } = usePendingGiftState();

	// biome-ignore lint/plugin/no-unreasoned-effect: marks in the gift-link store that a claim can open while mounted.
	useEffect(() => {
		setCanClaim(true);
		return () => setCanClaim(false);
	}, []);

	// biome-ignore lint/plugin/no-unreasoned-effect: reads Android's Play install referrer for a gift code, once.
	useEffect(() => {
		if (Platform.OS !== "android" || !referrerUnread()) {
			return;
		}
		const read = async () => {
			try {
				keepReferrerGift(await getInstallReferrerAsync());
			} catch {
				// No Play Store (an emulator, a sideload): no referrer to wait for.
				keepReferrerGift(null);
			}
		};
		read();
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: code, promptDue and referrerRead are triggers: the store's fields re-run this once the referrer is read, or a code kept.
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a kept gift link (expo-router) once nothing covers the app.
	useEffect(() => {
		// "/" is the landing hand-off to Today: open over Today, not under it.
		if (
			!uncovered ||
			pathname === "/" ||
			isPresented(pathname) ||
			awaitsReferrer(Platform.OS)
		) {
			return;
		}
		const open = takePendingGift();
		if (open?.kind === "claim") {
			sendRoute({
				action: "push",
				href: { params: { code: open.code }, pathname: "/gift/[code]" },
			});
		} else if (open?.kind === "prompt") {
			sendRoute({ action: "push", href: "/gift-code" });
		}
		// The store's fields re-run this once the referrer is read, or a code kept.
	}, [code, promptDue, referrerRead, uncovered, pathname, isPresented]);

	return null;
}
