import type { ReactNode } from "react";
import { AppMenu } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import { type Act, flatActs, menuOf, spokenActs } from "../acts/acts";
import { COPY } from "../copy";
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

/** The row for what Xolace tells everyone, while something in it is unread. */
export type XolaceMenuProps = Omit<RowMenuProps, "row">;

const JUST_READ: Act[] = ["read"];

/** All there is to do with it: it can't be muted, archived or marked unread. */
export function XolaceMenu({
	children,
	connected,
	label,
	onAct,
	onPress,
}: XolaceMenuProps) {
	return (
		<AppMenu
			items={menuOf(JUST_READ, connected)}
			onHold
			onPick={onAct}
			title={COPY.announcements.name}
		>
			<PressScale
				accessibilityLabel={label}
				card
				onPress={onPress}
				testID="xolace-row"
				{...spokenActs(JUST_READ, onAct)}
			>
				{children}
			</PressScale>
		</AppMenu>
	);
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
	const acts = flatActs({ ...row, reading: row });
	return (
		<AppMenu
			items={menuOf(acts, connected)}
			onHold
			onPick={onAct}
			title={row.name}
		>
			<PressScale
				accessibilityLabel={label}
				card
				onPress={onPress}
				testID="chat-row"
				{...spokenActs(acts, onAct)}
			>
				{children}
			</PressScale>
		</AppMenu>
	);
}
