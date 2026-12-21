// PROTOTYPE (throwaway, #1275). The two sheets Connect opens: a request (as a page sheet for
// iMessage, as a thread-shaped screen with Signal's bottom bar for Signal) and the roster.
import { type ReactNode, useState } from "react";
import { Alert, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { DIRECTORY } from "../../dev/fixtures";
import { Roster, RosterFilters } from "../../roster/roster";
import { filterChips, rosterCards } from "../../roster/roster-model";
import { actions, useProtoConnect } from "../use-proto-connect";
import { RequestButtons, RequestHead, SafetyTips } from "./request-card";

export function ProtoSheets({ request }: { request: "sheet" | "thread" }) {
	const { sheet, chats } = useProtoConnect();
	const chat =
		sheet?.kind === "request"
			? chats.find((c) => c.id === sheet.id)
			: undefined;
	let body: ReactNode = null;
	if (chat && request === "thread") {
		body = <RequestThread chatId={chat.id} />;
	} else if (chat) {
		body = (
			<ScrollView
				className="flex-1 bg-background"
				contentContainerClassName="gap-6 px-5 pt-10 pb-12"
			>
				<RequestHead chat={chat} />
				<SafetyTips />
				<RequestButtons chat={chat} stacked />
			</ScrollView>
		);
	}
	return (
		<>
			<Modal
				animationType="slide"
				onRequestClose={actions.closeSheet}
				presentationStyle={request === "thread" ? "fullScreen" : "pageSheet"}
				visible={chat !== undefined}
			>
				{body}
			</Modal>
			<Modal
				animationType="slide"
				onRequestClose={actions.closeSheet}
				presentationStyle="pageSheet"
				visible={sheet?.kind === "roster"}
			>
				<RosterSheet />
			</Modal>
		</>
	);
}

/** Signal's request: the thread opens empty, the tips sit where messages would, the answer is a bar. */
function RequestThread({ chatId }: { chatId: string }) {
	const chat = useProtoConnect().chats.find((c) => c.id === chatId);
	const insets = useSafeAreaInsets();
	const fg = useTokenColor("foreground");
	if (!chat) {
		return null;
	}
	return (
		<View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
			<View className="h-11 flex-row items-center px-3">
				<PressScale hitSlop={10} onPress={actions.closeSheet}>
					<Icon color={fg} name="chevron.left" size={20} />
				</PressScale>
				<AppText center className="flex-1" variant="subhead" weight="semibold">
					{chat.name}
				</AppText>
				<View className="w-5" />
			</View>
			<ScrollView contentContainerClassName="grow justify-center gap-6 px-5 py-8">
				<RequestHead chat={chat} />
				<SafetyTips />
			</ScrollView>
			<View
				className="gap-3 border-separator border-t px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 8 }}
			>
				<AppText center color="muted" variant="caption">
					Accept to start the chat. Nothing they write reaches you before you
					do.
				</AppText>
				<RequestButtons chat={chat} />
				<PressScale
					onPress={() => Alert.alert("Report", "Opens the report sheet.")}
				>
					<AppText center color="dangerInk" variant="detail">
						Report
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}

function RosterSheet() {
	const [filter, setFilter] = useState<string | null>(null);
	const roster = {
		cards: rosterCards(DIRECTORY, [], filter, null),
		filter,
		filters: filterChips(DIRECTORY, filter),
	};
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-4 px-4 pt-6 pb-12"
		>
			<View className="flex-row items-center justify-between">
				<AppText variant="title">Find a Xolacer</AppText>
				<PressScale onPress={actions.closeSheet}>
					<AppText color="accentInk" variant="callout" weight="semibold">
						Done
					</AppText>
				</PressScale>
			</View>
			<AppText color="muted" variant="detail">
				Trained peers, not therapists or AI. Ask one; they'll answer when they
				can.
			</AppText>
			<RosterFilters onFilter={setFilter} roster={roster} />
			<Roster
				onFilter={setFilter}
				onOpen={(card) =>
					Alert.alert(card.name, "Opens their profile and the ask flow.")
				}
				roster={roster}
			/>
		</ScrollView>
	);
}
