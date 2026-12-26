import type { ReactNode } from "react";
import { AppMenu, type AppMenuItem } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { type Act, canDo, flatActs, labelOf, spokenActs } from "./acts";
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

/** For `AppMenu`, which is Android's. The first greyed one says why. */
export const menuOf = (acts: Act[], connected: boolean): AppMenuItem<Act>[] => {
	const first = acts.find((act) => !canDo(act, connected));
	return acts.map((act) => ({
		description: act === first ? NEEDS_CONNECTION : undefined,
		disabled: !canDo(act, connected),
		key: act,
		label: labelOf(act),
	}));
};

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
