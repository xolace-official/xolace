// PROTOTYPE (throwaway, #1275). The request a Xolacer reads before saying yes. A request has no
// timeline (ADR 0015), so there's nothing of the seeker's to show: who, from where, when it
// lapses, and the safety tips. Signal's line keeps reading a request free of pressure.
import { useState } from "react";
import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { SAFETY_TIPS } from "../proto-fixtures";
import type { ProtoChat } from "../proto-model";
import { actions } from "../use-proto-connect";
import { ProtoAvatar } from "./row-bits";

export function RequestHead({ chat }: { chat: ProtoChat }) {
	const r = chat.request;
	return (
		<View className="items-center gap-2">
			<ProtoAvatar chat={chat} size={72} />
			<AppText center variant="headline">
				{chat.name} would like to talk
			</AppText>
			<AppText center color="muted" variant="detail">
				{r?.origin} · {r?.expiresIn}
				{r && r.asks > 1 ? " · Asked you before" : ""}
			</AppText>
			<AppText center color="muted" variant="caption">
				They won't know you've read this until you answer.
			</AppText>
		</View>
	);
}

export function SafetyTips({ collapsible }: { collapsible?: boolean }) {
	const [open, setOpen] = useState(!collapsible);
	const ink = useTokenColor("accent-ink");
	return (
		<View className="gap-3 rounded-card bg-surface-secondary p-4">
			<PressScale
				className="flex-row items-center justify-between"
				disabled={!collapsible}
				onPress={() => setOpen((o) => !o)}
			>
				<View className="flex-row items-center gap-2">
					<Icon color={ink} name="checkmark.shield" size={16} />
					<AppText variant="subhead" weight="semibold">
						Before you say yes
					</AppText>
				</View>
				{collapsible ? (
					<Icon
						color={ink}
						name={open ? "chevron.up" : "chevron.down"}
						size={13}
					/>
				) : null}
			</PressScale>
			{open
				? SAFETY_TIPS.map((t) => (
						<View className="flex-row gap-3" key={t.text}>
							<View className="w-5 items-center pt-0.5">
								<Icon color={ink} name={t.icon} size={15} />
							</View>
							<AppText className="flex-1" color="muted" variant="detail">
								{t.text}
							</AppText>
						</View>
					))
				: null}
		</View>
	);
}

export function RequestButtons({
	chat,
	stacked,
}: {
	chat: ProtoChat;
	stacked?: boolean;
}) {
	return (
		<View className={stacked ? "gap-2" : "flex-row gap-2"}>
			<GlassButton
				className="h-12 flex-1 items-center justify-center"
				fill="accent"
				onPress={() => actions.accept(chat.id)}
			>
				<AppText color="accentForeground" variant="callout" weight="semibold">
					Accept
				</AppText>
			</GlassButton>
			<GlassButton
				className="h-12 flex-1 items-center justify-center"
				fill="secondary"
				onPress={() =>
					Alert.alert(
						"Not now?",
						`${chat.name} will hear you can't take this one on.`,
						[
							{ style: "cancel", text: "Cancel" },
							{ onPress: () => actions.decline(chat.id), text: "Decline" },
							{
								onPress: () => actions.decline(chat.id),
								style: "destructive",
								text: "Decline and report",
							},
						]
					)
				}
			>
				<AppText variant="callout" weight="semibold">
					Not now
				</AppText>
			</GlassButton>
		</View>
	);
}
