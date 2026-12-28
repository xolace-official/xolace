import { Button, ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import { type ReactElement, type ReactNode, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { PressScale } from "@/components/shared/press-scale";
import { ThemedHost } from "@/components/shared/themed-host";
import { ActItems } from "../acts/act-items";
import {
	ACT_ICON,
	type Act,
	flatActs,
	labelOf,
	spokenActs,
} from "../acts/acts";
import { ChatPeek } from "./chat-peek";
import type { RowMenuProps, XolaceMenuProps } from "./row-menu";

/** A scroll or a long press must not first show as a tap. */
const PRESS_DELAY_MS = 130;
const JUST_READ: Act[] = ["read"];

/** A long press opens the native context menu, with a peek at the chat over it. */
export function RowMenu({
	children,
	connected,
	label,
	onAct,
	onPress,
	row,
}: RowMenuProps) {
	const chat = { ...row, reading: row };
	return (
		<Held
			acts={flatActs(chat)}
			items={<ActItems chat={chat} connected={connected} onAct={onAct} />}
			label={label}
			onAct={onAct}
			onPress={onPress}
			peek={<ChatPeek row={row} />}
			testID="chat-row"
		>
			{children}
		</Held>
	);
}

/** All there is to do with it: it can't be muted, archived or marked unread. The row lifts itself. */
export function XolaceMenu({
	children,
	label,
	onAct,
	onPress,
}: XolaceMenuProps) {
	return (
		<Held
			acts={JUST_READ}
			items={
				<Button
					label={labelOf("read")}
					onPress={() => onAct("read")}
					systemImage={ACT_ICON.read.ios}
				/>
			}
			label={label}
			onAct={onAct}
			onPress={onPress}
			testID="xolace-row"
		>
			{children}
		</Held>
	);
}

function Held({
	acts,
	children,
	items,
	label,
	onAct,
	onPress,
	peek,
	testID,
}: Pick<RowMenuProps, "children" | "label" | "onAct" | "onPress"> & {
	/** What `items` can do, for a screen reader. */
	acts: Act[];
	items: ReactNode;
	peek?: ReactElement;
	testID: string;
}) {
	const screen = useWindowDimensions().width;
	const [width, setWidth] = useState(screen);
	return (
		<View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
			<ThemedHost matchContents={{ vertical: true }}>
				<ContextMenu>
					<ContextMenu.Items>{items}</ContextMenu.Items>
					<ContextMenu.Trigger>
						<RNHostView matchContents={{ vertical: true }}>
							<PressScale
								accessibilityLabel={label}
								card
								onPress={onPress}
								style={{ width }}
								testID={testID}
								unstable_pressDelay={PRESS_DELAY_MS}
								{...spokenActs(acts, onAct)}
							>
								{children}
							</PressScale>
						</RNHostView>
					</ContextMenu.Trigger>
					{peek ? (
						<ContextMenu.Preview>
							<RNHostView matchContents>{peek}</RNHostView>
						</ContextMenu.Preview>
					) : null}
				</ContextMenu>
			</ThemedHost>
		</View>
	);
}
