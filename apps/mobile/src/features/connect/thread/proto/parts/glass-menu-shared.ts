// PROTOTYPE (throwaway, #1271). What D's glass long-press pieces share across platforms.
import type { Image } from "@expo/ui/swift-ui";
import type { ComponentProps } from "react";
import type { IconName } from "@/components/shared/icon";
import type { MenuAction, MenuItem, ProtoMessage } from "../proto-model";

type SFSymbol = NonNullable<ComponentProps<typeof Image>["systemName"]>;

/** #1284: D's glass, or iOS's system material where there's none (D2 on iOS). */
export type Surface = "glass" | "material";

export interface StripProps {
	disabled: boolean;
	/** Under the sliding finger: a tapback's index, or REACTIONS.length for "+". */
	hover?: number;
	m: ProtoMessage;
	onMore: () => void;
	onReact: (emoji: string) => void;
	surface?: Surface;
}

export interface PanelProps {
	/** The row under the sliding finger. */
	hover?: number;
	items: MenuItem[];
	offline: boolean;
	onRun: (item: MenuItem) => void;
	surface?: Surface;
}

export interface GridProps {
	onPick: (emoji: string) => void;
	surface?: Surface;
}

export const ACTION_SYMBOL: Record<MenuAction, SFSymbol> = {
	copy: "doc.on.doc",
	delete: "trash",
	edit: "pencil",
	editBlocked: "pencil",
	pickBackUp: "arrow.uturn.backward",
	reply: "arrowshape.turn.up.left",
	report: "exclamationmark.bubble",
};

/** The same rows drawn by React Native: an SF Symbol on iOS, a Material Symbol on Android. */
export const ACTION_ICON: Record<MenuAction, IconName> = {
	copy: { android: "content_copy", ios: "doc.on.doc" },
	delete: { android: "delete", ios: "trash" },
	edit: { android: "edit", ios: "pencil" },
	editBlocked: { android: "edit", ios: "pencil" },
	pickBackUp: { android: "undo", ios: "arrow.uturn.backward" },
	reply: { android: "reply", ios: "arrowshape.turn.up.left" },
	report: { android: "flag", ios: "exclamationmark.bubble" },
};

/**
 * The geometry use-slide-pick.ts assumes, so every take's hold-and-slide lines up: the
 * strip is a pill of tapbacks, an 8 pt gap, then a "+" circle as tall as the pill; the
 * panel has 6 pt of padding top and bottom, equal rows, and a 13 pt divider before the
 * risky rows.
 */
export const STRIP_PILL_H = 52;
export const PANEL_PAD_Y = 6;
export const DIVIDER_H = 13;

/** Before the first risky row (Delete for everyone, Report), unless it's the first row. */
export function dividerBefore(items: MenuItem[], i: number): boolean {
	return Boolean(items[i].danger && i > 0 && !items[i - 1].danger);
}

/** Behind "+": enough to feel like a picker, without a real emoji keyboard. */
export const MORE_EMOJI = [
	...("🥰😊🤗😌🥹😅🙂😔😞😩😤😡🥺😴🤍💛💚💙💜🫶👏🙌💪🤝✨🔥🌱☀️🌧️🌈🎉💐☕🍵🫂🤞✌️👀💯".match(
		/\p{Extended_Pictographic}\uFE0F?/gu
	) ?? []),
];
