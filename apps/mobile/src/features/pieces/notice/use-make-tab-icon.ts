import type { NativeTabsTriggerIconProps } from "expo-router/native-tabs";
import { useEffect, useState } from "react";
import { useScheme } from "@/design/scheme";
import { useTokenColors } from "@/lib/use-token-color";
import { plusWithDot } from "./tab-icon";

/**
 * The ink iOS 26 draws the glass Make button's plus in, so ours matches it
 * on every theme: not a theme colour but the system's own. Measured on iOS
 * 26.5: light draws black at about half opacity over the glass, dark draws
 * it near-white.
 */
const SYSTEM_GLYPH_INK = {
	dark: "rgb(255, 255, 255)",
	light: "rgba(0, 0, 0, 0.54)",
} as const;

/**
 * The Make tab's icon while a piece is unseen (#1005): the plus with the dot
 * inside it, for iOS 26's glass button, where the system badge is clipped.
 * Null while there is no dot (the tab keeps its own `plus`) or Skia can't
 * draw. Selected, the plus takes the accent, as iOS tints it.
 */
export function useMakeTabIcon(
	dot: boolean
): NativeTabsTriggerIconProps | null {
	const scheme = useScheme();
	const [accent, danger] = useTokenColors(["accent", "danger"]);
	const [icon, setIcon] = useState<NativeTabsTriggerIconProps | null>(null);

	useEffect(() => {
		if (!dot) {
			setIcon(null);
			return;
		}
		const plain = plusWithDot(SYSTEM_GLYPH_INK[scheme], danger);
		const selected = plusWithDot(accent, danger);
		setIcon(
			plain && selected
				? { renderingMode: "original", src: { default: plain, selected } }
				: null
		);
	}, [dot, scheme, accent, danger]);

	return icon;
}
