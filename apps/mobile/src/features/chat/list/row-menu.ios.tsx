import { ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { PressScale } from "@/components/shared/press-scale";
import { ThemedHost } from "@/components/shared/themed-host";
import { ActItems } from "../acts/act-items";
import { spokenActs } from "../acts/acts";
import { ChatPeek } from "./chat-peek";
import type { RowMenuProps } from "./row-menu";

/** A scroll or a long press must not first show as a tap. */
const PRESS_DELAY_MS = 130;

/** A long press opens the native context menu, with a peek at the chat over it. */
export function RowMenu({
	children,
	connected,
	label,
	onAct,
	onPress,
	row,
}: RowMenuProps) {
	const screen = useWindowDimensions().width;
	const [width, setWidth] = useState(screen);
	return (
		<View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
			<ThemedHost matchContents={{ vertical: true }}>
				<ContextMenu>
					<ContextMenu.Items>
						<ActItems
							chat={{ ...row, reading: row }}
							connected={connected}
							onAct={onAct}
						/>
					</ContextMenu.Items>
					<ContextMenu.Trigger>
						<RNHostView matchContents={{ vertical: true }}>
							<PressScale
								accessibilityLabel={label}
								card
								onPress={onPress}
								style={{ width }}
								testID="chat-row"
								unstable_pressDelay={PRESS_DELAY_MS}
								{...spokenActs({ ...row, reading: row }, onAct)}
							>
								{children}
							</PressScale>
						</RNHostView>
					</ContextMenu.Trigger>
					<ContextMenu.Preview>
						<RNHostView matchContents>
							<ChatPeek row={row} />
						</RNHostView>
					</ContextMenu.Preview>
				</ContextMenu>
			</ThemedHost>
		</View>
	);
}
