import type { ReactNode } from "react";
import { AppMenu } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import { type Act, flatActs, menuOf, spokenActs } from "../acts/acts";
import type { ChatRow } from "./list-model";

export interface RowMenuProps {
	/** How the row looks. */
	children: ReactNode;
	connected: boolean;
	/** What a screen reader says of it. */
	label: string;
	onAct: (act: Act) => void;
	onPress: () => void;
	row: ChatRow;
}

/** Android's: a long press opens a menu at the row. Nothing nests in it, and nothing peeks. */
export function RowMenu({
	children,
	connected,
	label,
	onAct,
	onPress,
	row,
}: RowMenuProps) {
	return (
		<AppMenu
			items={menuOf(flatActs({ ...row, reading: row }), connected)}
			onHold
			onPick={onAct}
			title={row.name}
		>
			<PressScale
				accessibilityLabel={label}
				card
				onPress={onPress}
				testID="chat-row"
				{...spokenActs({ ...row, reading: row }, onAct)}
			>
				{children}
			</PressScale>
		</AppMenu>
	);
}
