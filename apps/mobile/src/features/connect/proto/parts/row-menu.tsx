// PROTOTYPE (throwaway, #1275). Android and web: a plain press; the long-press menu is iOS-only
// here (Android's thread feel is its own ticket).
import type { ReactElement, ReactNode } from "react";
import { PressScale } from "@/components/shared/press-scale";
import type { ProtoChat } from "../proto-model";

export function RowMenu({
	onPress,
	children,
}: {
	chat: ProtoChat;
	onPress: () => void;
	children: ReactNode;
	inset?: number;
	preview?: ReactElement;
}) {
	return (
		<PressScale card onPress={onPress}>
			{children}
		</PressScale>
	);
}
