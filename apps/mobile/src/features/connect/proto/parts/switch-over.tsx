// PROTOTYPE (throwaway, #1275). The switch-over's two Connect states (ADR 0019), one design each:
// the holding screen a v1 build shows before the flip, and the one-time intro after it, shaped
// like Apple's "What's New" sheet. The intro's order is fixed by The switch-over plan.
import { Alert, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { XolaceMark } from "../../parts/xolacer-avatar";
import { actions, useProtoConnect } from "../use-proto-connect";

const POINTS = [
	{
		body: "Edit or delete what you sent, see when it's been read, keep a draft, and read your chats with no signal.",
		icon: "sparkles",
		title: "What's new",
	},
	{
		body: "Messages from before today aren't here. Your Xolacers and your chats with them are.",
		icon: "clock.arrow.circlepath",
		title: "Earlier messages",
	},
	{
		body: "So Xolace can step in when someone may be in danger. Staff only read messages someone reports.",
		icon: "lock.shield",
		title: "Not end-to-end encrypted",
	},
	{
		body: "Every message is checked before it's delivered, and there's one way to report.",
		icon: "doc.text",
		link: "Read the chat policy",
		title: "Our chat policy changed",
	},
] as const;

export function Intro() {
	const { stage } = useProtoConnect();
	const insets = useSafeAreaInsets();
	const accent = useTokenColor("accent");
	return (
		<Modal
			animationType="slide"
			presentationStyle="fullScreen"
			visible={stage === "intro"}
		>
			<View
				className="flex-1 bg-background"
				style={{ paddingTop: insets.top + 36 }}
			>
				<ScrollView contentContainerClassName="gap-8 px-8 pb-8">
					<AppText center variant="display">
						Chat, rebuilt
					</AppText>
					{POINTS.map((p) => (
						<View className="flex-row gap-4" key={p.title}>
							<View className="w-9 items-center pt-1">
								<Icon color={accent} name={p.icon} size={28} />
							</View>
							<View className="flex-1 gap-1">
								<AppText variant="subhead" weight="semibold">
									{p.title}
								</AppText>
								<AppText color="muted" variant="detail">
									{p.body}
								</AppText>
								{"link" in p ? (
									<PressScale
										onPress={() =>
											Alert.alert("Chat policy", "Opens the policy page.")
										}
									>
										<AppText
											color="accentInk"
											variant="detail"
											weight="semibold"
										>
											{p.link} ›
										</AppText>
									</PressScale>
								) : null}
							</View>
						</View>
					))}
				</ScrollView>
				<View className="px-6" style={{ paddingBottom: insets.bottom + 12 }}>
					<GlassButton
						className="h-13 items-center justify-center"
						fill="accent"
						onPress={() => actions.setStage("list")}
					>
						<AppText color="accentForeground" variant="body" weight="semibold">
							Continue
						</AppText>
					</GlassButton>
				</View>
			</View>
		</Modal>
	);
}

/** All of Connect, announcements included, while a v1 build waits for the switch. */
export function Holding({ top }: { top: number }) {
	return (
		<View
			className="flex-1 items-center justify-center gap-4 bg-background px-10"
			style={{ paddingTop: top }}
		>
			<XolaceMark />
			<AppText center variant="headline">
				Chat is moving in
			</AppText>
			<AppText center color="muted" variant="callout">
				Your chats and announcements open here soon, in a chat we've rebuilt.
				Nothing to do: we'll let you know.
			</AppText>
			<PressScale
				className="mt-4 rounded-full bg-danger-wash px-4 py-2.5"
				onPress={() => Alert.alert("Get help now", "Opens crisis resources.")}
			>
				<AppText color="dangerInk" variant="detail" weight="semibold">
					In danger right now? Get help now
				</AppText>
			</PressScale>
		</View>
	);
}
