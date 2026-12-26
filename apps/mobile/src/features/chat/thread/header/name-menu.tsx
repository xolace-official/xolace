import type { ReactElement } from "react";
import { AppMenu } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import type { Act, ActsOn } from "../../list/acts";
import { flatActs } from "../../list/acts";
import { menuOf } from "../../list/row-menu";

export interface NameMenuProps {
	/** Whose thread it is: what they tap. */
	children: ReactElement;
	connected: boolean;
	label: string;
	onAct: (act: Act) => void;
	own: ActsOn;
}

/** What they can do with the chat, from the name over it. */
export function NameMenu({
	children,
	connected,
	label,
	onAct,
	own,
}: NameMenuProps) {
	return (
		<AppMenu
			align="center"
			items={menuOf(flatActs(own), connected)}
			onPick={onAct}
		>
			<PressScale accessibilityLabel={label} testID="thread-menu">
				{children}
			</PressScale>
		</AppMenu>
	);
}
