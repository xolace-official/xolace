import type { ReactElement } from "react";
import { AppMenu } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import { type Act, type ActsOn, flatActs, menuOf } from "../../acts/acts";

export interface NameMenuProps {
	/** Whose thread it is: what they tap. */
	children: ReactElement;
	connected: boolean;
	label: string;
	onAct: (act: Act) => void;
	/** Android's alone: SwiftUI doesn't tell of a menu that it is open. */
	onOpen: (isOpen: boolean) => void;
	own: ActsOn;
}

/** What they can do with the chat, from the name over it. */
export function NameMenu({
	children,
	connected,
	label,
	onAct,
	onOpen,
	own,
}: NameMenuProps) {
	return (
		<AppMenu
			align="center"
			items={menuOf(flatActs(own), connected, own.reports)}
			onOpen={onOpen}
			onPick={onAct}
		>
			<PressScale accessibilityLabel={label} testID="thread-menu">
				{children}
			</PressScale>
		</AppMenu>
	);
}
