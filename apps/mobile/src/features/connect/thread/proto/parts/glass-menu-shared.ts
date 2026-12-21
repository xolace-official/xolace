// PROTOTYPE (throwaway, #1271). What D's glass long-press pieces share across platforms.
import type { Image } from "@expo/ui/swift-ui";
import type { ComponentProps } from "react";
import type { MenuAction, MenuItem, ProtoMessage } from "../proto-model";

type SFSymbol = NonNullable<ComponentProps<typeof Image>["systemName"]>;

export interface StripProps {
	disabled: boolean;
	/** Under the sliding finger: a tapback's index, or REACTIONS.length for "+". */
	hover?: number;
	m: ProtoMessage;
	onMore: () => void;
	onReact: (emoji: string) => void;
}

export interface PanelProps {
	/** The row under the sliding finger. */
	hover?: number;
	items: MenuItem[];
	offline: boolean;
	onRun: (item: MenuItem) => void;
}

export interface GridProps {
	onPick: (emoji: string) => void;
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

/** Behind "+": enough to feel like a picker, without a real emoji keyboard. */
export const MORE_EMOJI = [
	...("🥰😊🤗😌🥹😅🙂😔😞😩😤😡🥺😴🤍💛💚💙💜🫶👏🙌💪🤝✨🔥🌱☀️🌧️🌈🎉💐☕🍵🫂🤞✌️👀💯".match(
		/\p{Extended_Pictographic}\uFE0F?/gu
	) ?? []),
];
