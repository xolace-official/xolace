import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Image, LinearGradient } from "@/components/shared/styled";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { STILLS } from "@/lib/quote-stills";
import { useTokenColors } from "@/lib/use-token-color";

const FADE_MS = 700;

/**
 * Quote backgrounds the name is read over, and how much each is darkened so white words stay
 * readable. All but the first are Xolace+ elsewhere; here they are a look at what is there.
 */
const VIEWS = [
	{ dim: 0.15, still: "first-light" },
	{ dim: 0.28, still: "still-water" },
	{ dim: 0.05, still: "moonrise" },
	{ dim: 0.6, still: "wildflowers" },
	{ dim: 0.15, still: "nebula" },
	{ dim: 0.5, still: "shallows" },
	{ dim: 0.5, still: "deep-forest" },
	{ dim: 0.34, still: "rooftops" },
] as const;

const fade = (reduced: boolean) =>
	reduced
		? shortFade()
		: FadeIn.duration(FADE_MS).reduceMotion(PLAY_AS_CHOSEN.reduceMotion);

/** The photo behind the name: one per idea, crossfading as the names change. */
export function NamePhotos({ at }: { at: number }) {
	const reduced = useEffectiveReducedMotion();
	const [top, high, low, foot] = useTokenColors(SHADES);
	// Swiping back past the first idea counts below zero.
	const index = ((at % VIEWS.length) + VIEWS.length) % VIEWS.length;
	const view = VIEWS[index] ?? VIEWS[0];
	// Kept underneath while the next fades in, so the page never shows between two photos.
	const [pair, setPair] = useState({ over: view, under: view });
	if (pair.over !== view) {
		setPair({ over: view, under: pair.over });
	}
	return (
		<Animated.View
			accessibilityElementsHidden
			className="absolute inset-0 bg-intake-photo-veil"
			entering={fade(reduced)}
			exiting={FadeOut.duration(
				reduced ? REDUCED_FADE_MS : FADE_MS / 2
			).reduceMotion(PLAY_AS_CHOSEN.reduceMotion)}
			importantForAccessibility="no-hide-descendants"
			pointerEvents="none"
		>
			<Photo view={pair.under} />
			<Animated.View
				className="absolute inset-0"
				entering={fade(reduced)}
				key={view.still}
			>
				<Photo view={view} />
			</Animated.View>
			<LinearGradient
				className="absolute inset-0"
				colors={[top, high, low, foot]}
				locations={SHADE_AT}
			/>
		</Animated.View>
	);
}

const SHADES = [
	"intake-photo-shade-top",
	"intake-photo-shade-high",
	"intake-photo-shade-low",
	"intake-photo-shade-foot",
] as const;
const SHADE_AT = [0, 0.4, 0.65, 1] as const;

function Photo({ view }: { view: (typeof VIEWS)[number] }) {
	return (
		<>
			<Image
				className="absolute inset-0"
				contentFit="cover"
				source={STILLS[view.still]}
			/>
			<View
				className="absolute inset-0 bg-intake-photo-veil"
				style={{ opacity: view.dim }}
			/>
		</>
	);
}
