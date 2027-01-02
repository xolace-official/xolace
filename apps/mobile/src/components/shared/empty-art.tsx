import { Image } from "expo-image";
import { EASING, EaseView, enter, FADE_IN, fadeTiming } from "@/design/ease";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

/** Flux, with the thing the screen will hold. One picture to a screen; never on a crisis screen. */
const SCENES = {
	/** Support kits. */
	basket: require("@/assets/images/flux/empty/basket.webp"),
	/** Announcements. */
	bell: require("@/assets/images/flux/empty/bell.webp"),
	/** Things to read, and what they saved of them. */
	book: require("@/assets/images/flux/empty/book.webp"),
	/** Moments. */
	jar: require("@/assets/images/flux/empty/jar.webp"),
	/** What Xolace remembers. */
	keepsake: require("@/assets/images/flux/empty/keepsake.webp"),
	/** A search or filter with no matches. */
	lens: require("@/assets/images/flux/empty/lens.webp"),
	/** Letters. */
	mailbox: require("@/assets/images/flux/empty/mailbox.webp"),
	/** Chats: a place kept beside the fire. */
	seat: require("@/assets/images/flux/empty/seat.webp"),
	/** What comes later: follow-ups, and lists the team still fills. */
	sprout: require("@/assets/images/flux/empty/sprout.webp"),
	/** Xolacers. */
	stools: require("@/assets/images/flux/empty/stools.webp"),
	/** Archived. */
	trunk: require("@/assets/images/flux/empty/trunk.webp"),
} as const;
export type EmptyScene = keyof typeof SCENES;

const SIZE = { height: 190, width: 220 } as const;
const RISE = 12;
const RISE_MS = 420;
const COME_UP = enter(
	{ opacity: 0, translateY: RISE },
	{ opacity: 1, translateY: 0 },
	fadeTiming(RISE_MS),
	{ duration: RISE_MS, easing: EASING.easeOut, type: "timing" },
	0
);

/** The picture over an empty screen's words, which say all of it: a screen reader skips it. */
export function EmptyArt({ scene }: { scene: EmptyScene }) {
	const reduced = useEffectiveReducedMotion();
	return (
		<EaseView
			{...(reduced ? FADE_IN : COME_UP)}
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
			pointerEvents="none"
		>
			<Image contentFit="contain" source={SCENES[scene]} style={SIZE} />
		</EaseView>
	);
}
