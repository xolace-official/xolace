// PROTOTYPE (throwaway, #1271). Android: D's long-press pieces as plain surfaces
// (glass-menu.ios.tsx draws them in SwiftUI glass).
import {
	GlassActions as RnActions,
	GlassEmojiGrid as RnGrid,
	GlassStrip as RnStrip,
} from "./glass-menu-rn";
import type { GridProps, PanelProps, StripProps } from "./glass-menu-shared";

export function GlassStrip(props: StripProps) {
	return <RnStrip {...props} />;
}

export function GlassActions(props: PanelProps) {
	return <RnActions {...props} />;
}

export function GlassEmojiGrid(props: GridProps) {
	return <RnGrid {...props} />;
}
