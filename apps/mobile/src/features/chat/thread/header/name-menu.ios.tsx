import { Menu, RNHostView } from "@expo/ui/swift-ui";
import {
	accessibilityIdentifier,
	accessibilityLabel,
} from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { ActItems } from "../../list/act-items";
import type { NameMenuProps } from "./name-menu";

/** What they can do with the chat, from the name over it. */
export function NameMenu({
	children,
	connected,
	label,
	onAct,
	own,
}: NameMenuProps) {
	return (
		<ThemedHost matchContents>
			<Menu
				label={<RNHostView matchContents>{children}</RNHostView>}
				modifiers={[
					accessibilityLabel(label),
					accessibilityIdentifier("thread-menu"),
				]}
			>
				<ActItems chat={own} connected={connected} onAct={onAct} />
			</Menu>
		</ThemedHost>
	);
}
