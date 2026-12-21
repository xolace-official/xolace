// PROTOTYPE (throwaway, #1284). D2 ("native") on iOS: D's own SwiftUI long-press pieces
// (glass-menu.ios.tsx), with the system material iOS 18 Messages draws where D has glass.
// The question it asks: can one SwiftUI menu serve every iOS, glass or not?
// native-menu.tsx is the Android take (Compose, a contextual bar).
import { GlassActions, GlassEmojiGrid, GlassStrip } from "./glass-menu";
import type { GridProps, PanelProps, StripProps } from "./glass-menu-shared";

function MaterialActions(props: PanelProps) {
	return <GlassActions {...props} surface="material" />;
}

function MaterialGrid(props: GridProps) {
	return <GlassEmojiGrid {...props} surface="material" />;
}

export const NATIVE_MENU = {
	Actions: MaterialActions as typeof GlassActions | null,
	contextBar: false as boolean,
	Grid: MaterialGrid as typeof GlassEmojiGrid | null,
	sheet: false as boolean,
};

export function NativeStrip(props: StripProps) {
	return <GlassStrip {...props} surface="material" />;
}

/** iOS keeps D's panel; only Android swaps it for a contextual bar. */
export function ContextBar(_props: {
	items: unknown[];
	offline: boolean;
	onRun: (item: never) => void;
	onClose: () => void;
	top: number;
}) {
	return null;
}
