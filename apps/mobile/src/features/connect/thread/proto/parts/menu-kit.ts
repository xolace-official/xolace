// PROTOTYPE (throwaway, #1284). Which long-press pieces D and each no-glass take draw.
import type { ComponentType } from "react";
import type { MenuItem } from "../proto-model";
import { fallbackOf, type Variant } from "../use-proto-thread";
import { DroidActions, DroidStrip } from "./droid-menu";
import { GlassActions, GlassEmojiGrid, GlassStrip } from "./glass-menu";
import {
	GlassActions as FlatActions,
	GlassEmojiGrid as FlatGrid,
	GlassStrip as FlatStrip,
} from "./glass-menu-rn";
import type { GridProps, PanelProps, StripProps } from "./glass-menu-shared";
import { ContextBar, NATIVE_MENU, NativeStrip } from "./native-menu";

export interface MenuKit {
	/** The panel under the bubble, or null when the actions live elsewhere. */
	Actions: ComponentType<PanelProps> | null;
	/** Under everything: D's blur, Signal's scrim, or nothing (a selected bubble). */
	backdrop: "blur" | "scrim" | "none";
	ContextBar: ComponentType<{
		items: MenuItem[];
		offline: boolean;
		onRun: (item: MenuItem) => void;
		onClose: () => void;
		top: number;
	}>;
	/** Android D2: actions in a contextual top bar. */
	contextBar: boolean;
	/** "+" swaps the panel for this grid, or opens a sheet (sheet: true). */
	Grid: ComponentType<GridProps> | null;
	Strip: ComponentType<StripProps>;
	sheet: boolean;
}

const none = () => null;

export function kitFor(v: Variant): MenuKit {
	const fb = fallbackOf(v);
	if (fb === "flat") {
		return {
			Actions: FlatActions,
			backdrop: "blur",
			ContextBar: none,
			contextBar: false,
			Grid: FlatGrid,
			Strip: FlatStrip,
			sheet: false,
		};
	}
	if (fb === "droid") {
		return {
			Actions: DroidActions,
			backdrop: "scrim",
			ContextBar: none,
			contextBar: false,
			Grid: null,
			Strip: DroidStrip,
			sheet: true,
		};
	}
	if (fb === "native") {
		return {
			...NATIVE_MENU,
			backdrop: NATIVE_MENU.contextBar ? "none" : "blur",
			ContextBar: ContextBar as MenuKit["ContextBar"],
			Strip: NativeStrip,
		};
	}
	return {
		Actions: GlassActions,
		backdrop: "blur",
		ContextBar: none,
		contextBar: false,
		Grid: GlassEmojiGrid,
		Strip: GlassStrip,
		sheet: false,
	};
}
