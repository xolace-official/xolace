// PROTOTYPE (throwaway, #1275). D's notices: rows that appear above Archived only while they're
// true, in place of cards. A Xolacer who hasn't published, a Xolacer who's paused, and a letter
// waiting to be opened (the header's envelope carries a badge too).
import { router } from "expo-router";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { actions, useProtoConnect } from "../use-proto-connect";
import { Lined } from "./mix-top";

function NoticeRow({
	icon,
	title,
	body,
	onPress,
}: {
	icon: ComponentProps<typeof Icon>["name"];
	title: string;
	body: string;
	onPress: () => void;
}) {
	const accent = useTokenColor("accent-ink");
	const subtle = useTokenColor("subtle");
	return (
		<PressScale
			card
			className="flex-row items-center gap-3 pl-4"
			onPress={onPress}
		>
			<View className="size-[52px] items-center justify-center rounded-full bg-accent-wash">
				<Icon color={accent} name={icon} size={22} />
			</View>
			<Lined>
				<View className="flex-row items-center gap-2">
					<View className="flex-1 gap-0.5">
						<AppText variant="subhead" weight="semibold">
							{title}
						</AppText>
						<AppText color="muted" numberOfLines={2} variant="detail">
							{body}
						</AppText>
					</View>
					<Icon
						color={subtle}
						name="chevron.right"
						size={13}
						weight="semibold"
					/>
				</View>
			</Lined>
		</PressScale>
	);
}

export function Notices() {
	const s = useProtoConnect();
	const xolacer = s.me === "xolacer";
	return (
		<>
			{xolacer && !s.published ? (
				<NoticeRow
					body="People can't find you until it's published."
					icon="person.crop.circle.badge.plus"
					onPress={() => actions.setPublished(true)}
					title="Set up your Xolacer profile"
				/>
			) : null}
			{xolacer && s.published && s.paused ? (
				<NoticeRow
					body="No new requests reach you. Your chats carry on."
					icon="moon.zzz"
					onPress={() => actions.setPaused(false)}
					title="You're paused"
				/>
			) : null}
			{s.letterWaiting ? (
				<NoticeRow
					body="Someone wrote you a few kind lines."
					icon="envelope.open"
					onPress={() => {
						actions.setLetterWaiting(false);
						router.push("/letters");
					}}
					title="A letter arrived"
				/>
			) : null}
		</>
	);
}
