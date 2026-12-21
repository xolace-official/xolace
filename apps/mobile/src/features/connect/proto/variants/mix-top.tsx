// PROTOTYPE (throwaway, #1275). D's rows above the chats, WhatsApp's way: Archived first (icon in
// the avatar column, count on the right), then a Xolacer's requests, then announcements as one
// pinned "Xolace" row. Each sits on the same hairline as the chat rows below.
import { router } from "expo-router";
import { type ComponentProps, createContext, type ReactNode, use } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolaceMark } from "../../parts/xolacer-avatar";
import { useLifted } from "../parts/swipe-row";
import { whenOf } from "../proto-model";
import { actions, useProtoConnect } from "../use-proto-connect";

/** E's switch: no hairlines, and rows breathe a little more instead (Signal, rakazo, t3code). */
export const Flat = createContext(false);

/** The row's text column: the hairline starts here, like WhatsApp and Messages. */
export function Lined({ children }: { children: ReactNode }) {
	const lifted = useLifted();
	const flat = use(Flat);
	return (
		<View
			className={cn(
				"min-w-0 flex-1 justify-center gap-0.5 self-stretch border-separator pr-4",
				flat ? "py-3" : "py-2.5"
			)}
			style={{
				borderBottomWidth: lifted || flat ? 0 : StyleSheet.hairlineWidth,
			}}
		>
			{children}
		</View>
	);
}

function IconRow({
	icon,
	label,
	right,
	onPress,
}: {
	icon: ComponentProps<typeof Icon>["name"];
	label: string;
	right: ReactNode;
	onPress: () => void;
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale
			card
			className="flex-row items-center gap-3 pl-4"
			onPress={onPress}
		>
			<View className="h-12 w-[52px] items-center justify-center">
				<Icon color={muted} name={icon} size={21} />
			</View>
			<Lined>
				<View className="flex-row items-center">
					<AppText className="flex-1" variant="subhead" weight="medium">
						{label}
					</AppText>
					{right}
				</View>
			</Lined>
		</PressScale>
	);
}

export function ArchivedRow({ count }: { count: number }) {
	const flat = use(Flat);
	return (
		<IconRow
			icon="archivebox"
			label="Archived"
			onPress={() =>
				router.push(`/connect/archived?variant=${flat ? "flat" : "mix"}`)
			}
			right={
				<AppText color="muted" variant="detail">
					{count}
				</AppText>
			}
		/>
	);
}

export function RequestsRow({ count }: { count: number }) {
	return (
		<IconRow
			icon="person.crop.circle.badge.plus"
			label="Requests"
			onPress={() => actions.setFilter("requests")}
			right={
				<View className="min-w-5 items-center rounded-full bg-accent px-1.5 py-px">
					<AppText color="accentForeground" variant="caption" weight="semibold">
						{count}
					</AppText>
				</View>
			}
		/>
	);
}

export function PinnedXolace() {
	const { announcements, announcementsUnread } = useProtoConnect();
	const [latest] = announcements;
	const accent = useTokenColor("accent");
	const muted = useTokenColor("muted");
	return (
		<PressScale
			card
			className="flex-row items-center gap-3 pl-4"
			onPress={() => {
				actions.readAnnouncements();
				Alert.alert(
					"Announcements",
					"Opens announcements (not in this prototype)."
				);
			}}
		>
			<View className="size-[52px] items-center justify-center">
				<XolaceMark />
			</View>
			<Lined>
				<View className="flex-row items-center gap-1">
					<AppText variant="subhead" weight="semibold">
						Xolace
					</AppText>
					<Icon color={accent} name="checkmark.seal.fill" size={13} />
					<View className="flex-1" />
					<AppText
						color={announcementsUnread ? "accentInk" : "muted"}
						variant="caption"
					>
						{latest ? whenOf(latest.at, Date.now()) : ""}
					</AppText>
				</View>
				<View className="flex-row items-center gap-2">
					<AppText
						className="flex-1"
						color="muted"
						numberOfLines={2}
						variant="detail"
					>
						{latest?.title}: {latest?.text}
					</AppText>
					{announcementsUnread ? (
						<View className="size-2.5 rounded-full bg-accent" />
					) : (
						<Icon color={muted} name="pin.fill" size={12} />
					)}
				</View>
			</Lined>
		</PressScale>
	);
}
