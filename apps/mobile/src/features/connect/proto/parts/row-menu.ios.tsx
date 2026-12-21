// PROTOTYPE (throwaway, #1275). A row's long-press: the native context menu, with Mute as a
// nested menu of the v1 choices. Same items for every variant; what differs is the row.
import {
	Button,
	ContextMenu,
	Divider,
	Menu,
	RNHostView,
} from "@expo/ui/swift-ui";
import { type ReactElement, type ReactNode, useState } from "react";
import { Alert, useWindowDimensions, View } from "react-native";
import { PressScale } from "@/components/shared/press-scale";
import { ThemedHost } from "@/components/shared/themed-host";
import { type Mute, muteLabel, type ProtoChat } from "../proto-model";
import { actions } from "../use-proto-connect";

const MUTES: Exclude<Mute, null>[] = ["1h", "8h", "1w", "on"];

export function RowMenu({
	chat,
	onPress,
	children,
	inset = 0,
	preview,
}: {
	chat: ProtoChat;
	onPress: () => void;
	children: ReactNode;
	inset?: number;
	/** Lifted above the menu on a long press (D and E's peek). */
	preview?: ReactElement;
}) {
	const screen = useWindowDimensions().width;
	const [measured, setMeasured] = useState<number | null>(null);
	const width = measured ?? screen - inset * 2;
	return (
		<View onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
			<ThemedHost matchContents={{ vertical: true }}>
				<ContextMenu>
					<ContextMenu.Items>
						<Items chat={chat} />
					</ContextMenu.Items>
					<ContextMenu.Trigger>
						<RNHostView matchContents={{ vertical: true }}>
							<PressScale
								card
								onPress={onPress}
								style={{ width }}
								unstable_pressDelay={130}
							>
								{children}
							</PressScale>
						</RNHostView>
					</ContextMenu.Trigger>
					{preview ? (
						<ContextMenu.Preview>
							<RNHostView matchContents>{preview}</RNHostView>
						</ContextMenu.Preview>
					) : null}
				</ContextMenu>
			</ThemedHost>
		</View>
	);
}

function Items({ chat }: { chat: ProtoChat }) {
	if (chat.status === "incoming") {
		return (
			<>
				<Button
					label="Read the request"
					onPress={() => actions.openRequest(chat.id)}
					systemImage="envelope.open"
				/>
				<Button
					label="Accept"
					onPress={() => actions.accept(chat.id)}
					systemImage="checkmark.circle"
				/>
				{/* biome-ignore lint/a11y/useValidAriaRole: SwiftUI's button role. */}
				<Button
					label="Decline"
					onPress={() => actions.decline(chat.id)}
					role="destructive"
					systemImage="xmark.circle"
				/>
			</>
		);
	}
	return (
		<>
			<Button
				label={chat.unread > 0 ? "Mark as read" : "Mark as unread"}
				onPress={() => actions.markRead(chat.id, chat.unread > 0)}
				systemImage={chat.unread > 0 ? "message" : "message.badge"}
			/>
			{chat.muted ? (
				<Button
					label="Unmute"
					onPress={() => actions.mute(chat.id, null)}
					systemImage="bell"
				/>
			) : (
				<Menu label="Mute" systemImage="bell.slash">
					{MUTES.map((m) => (
						<Button
							key={m}
							label={muteLabel[m]}
							onPress={() => actions.mute(chat.id, m)}
						/>
					))}
				</Menu>
			)}
			{chat.status === "resting" ? (
				<Button
					label="Pick this back up"
					onPress={() => actions.pickBack(chat.id)}
					systemImage="arrow.uturn.forward"
				/>
			) : null}
			<Button
				label={chat.archived ? "Unarchive" : "Archive"}
				onPress={() => actions.archive(chat.id, !chat.archived)}
				systemImage={chat.archived ? "tray.and.arrow.up" : "archivebox"}
			/>
			{chat.status === "open" || chat.status === "resting" ? (
				<>
					<Divider />
					{/* biome-ignore lint/a11y/useValidAriaRole: SwiftUI's button role. */}
					<Button
						label="Report or block"
						onPress={() =>
							Alert.alert(
								"Report or block",
								"Opens the report sheet (thread prototype)."
							)
						}
						role="destructive"
						systemImage="exclamationmark.bubble"
					/>
				</>
			) : null}
		</>
	);
}
