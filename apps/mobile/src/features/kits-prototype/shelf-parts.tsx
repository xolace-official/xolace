// PROTOTYPE (#1192): parts the shelf variants and kit pages share. Throwaway.
import { router } from "expo-router";
import { ActionSheetIOS, Alert, Platform, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { KIND_ICON } from "./fixtures";
import { KitLink } from "./kit-link";
import { addKit } from "./kit-page-4";
import { KitCover } from "./parts";
import {
	isVouched,
	type Maker,
	makerKey,
	makerLine,
	remixLine,
	SHELF,
	SHELF_COPY,
	type ShelfKit,
} from "./shelf-fixtures";
import { blockMaker, hideKit, useShelf } from "./shelf-store";

export const openKit = (id: string) => {
	playSoftPress();
	router.push({ params: { id }, pathname: "/kits-prototype-kit" });
};

export const openNeed = (need: string) => {
	playSoftPress();
	router.push({ params: { need }, pathname: "/kits-prototype-need" });
};

export const openShelf = () => {
	playSoftPress();
	router.push("/kits-prototype-shelf");
};

/** Kits this user can see: not hidden after a report, not by a blocked maker. */
export function useVisibleKits(): ShelfKit[] {
	const { blocked, hidden } = useShelf();
	return SHELF.filter(
		(k) => !(hidden.includes(k.id) || blocked.includes(makerKey(k.maker)))
	);
}

export const explainVouched = () =>
	Alert.alert(SHELF_COPY.vouched, SHELF_COPY.vouchedWhy);

export function MakerLine({
	maker,
	size = "footnote",
}: {
	maker: Maker;
	size?: "footnote" | "callout";
}) {
	const ink = useTokenColor("accent-ink");
	return (
		<View className="flex-row flex-wrap items-center gap-1">
			<AppText color="muted" numberOfLines={1} variant={size}>
				{makerLine(maker)}
			</AppText>
			{isVouched(maker) ? (
				<PressScale
					className="flex-row items-center gap-0.5"
					onPress={explainVouched}
				>
					<Icon
						color={ink}
						name={{ android: "verified", ios: "checkmark.seal.fill" }}
						size={size === "callout" ? 14 : 12}
					/>
					<AppText color="accentInk" variant={size}>
						{maker.kind === "partner" ? "vouched by Xolace" : "Vouched"}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}

export function KindStrip({ kit }: { kit: ShelfKit }) {
	const muted = useTokenColor("muted");
	return (
		<View className="flex-row gap-1.5">
			{kit.items.map((i) => (
				<Icon color={muted} key={i.key} name={KIND_ICON[i.kind]} size={13} />
			))}
		</View>
	);
}

/** A tall card for rails. */
export function KitCard({
	kit,
	width = 200,
}: {
	kit: ShelfKit;
	width?: number;
}) {
	const remix = remixLine(kit);
	const { page } = useShelf();
	const card = (
		<PressScale
			className="gap-2"
			onPress={page === "4" ? undefined : () => openKit(kit.id)}
			style={{ width }}
		>
			<KitCover cover={kit.cover} size={width} />
			<View className="gap-0.5">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} />
				{remix ? (
					<AppText color="subtle" numberOfLines={1} variant="caption">
						{remix}
					</AppText>
				) : null}
				<KindStrip kit={kit} />
			</View>
		</PressScale>
	);
	if (page !== "4") {
		return card;
	}
	return (
		<KitLink
			kit={kit}
			onAdd={() => addKit(kit)}
			onReport={() => reportKit(kit)}
		>
			{card}
		</KitLink>
	);
}

/** A full-width row; `why` is the private reason it fits this user. */
export function KitRowWide({ kit, why }: { kit: ShelfKit; why?: string }) {
	const { installed } = useShelf();
	const ink = useTokenColor("accent-ink");
	const remix = remixLine(kit);
	return (
		<PressScale
			className="flex-row gap-3 py-2.5"
			onPress={() => openKit(kit.id)}
		>
			<KitCover cover={kit.cover} size={64} />
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="body" weight="semibold">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} />
				<AppText color="muted" numberOfLines={2} variant="footnote">
					{kit.forWhen}
				</AppText>
				{remix ? (
					<AppText color="subtle" numberOfLines={1} variant="caption">
						{remix}
					</AppText>
				) : null}
				{why ? (
					<View className="mt-0.5 flex-row items-center gap-1">
						<Icon
							color={ink}
							name={{ android: "auto_awesome", ios: "sparkles" }}
							size={11}
						/>
						<AppText color="accentInk" numberOfLines={1} variant="caption">
							{why}
						</AppText>
					</View>
				) : null}
			</View>
			{installed.includes(kit.id) ? (
				<Icon
					color={ink}
					name={{ android: "check_circle", ios: "checkmark.circle.fill" }}
					size={20}
				/>
			) : null}
		</PressScale>
	);
}

function sheet(
	title: string,
	options: { text: string; destructive?: boolean; onPress: () => void }[]
) {
	if (Platform.OS === "ios") {
		ActionSheetIOS.showActionSheetWithOptions(
			{
				cancelButtonIndex: options.length,
				destructiveButtonIndex: options
					.map((o, i) => (o.destructive ? i : -1))
					.filter((i) => i >= 0),
				options: [...options.map((o) => o.text), "Cancel"],
				title,
			},
			(i) => options[i]?.onPress()
		);
		return;
	}
	Alert.alert(title, undefined, [
		...options.slice(0, 2).map((o) => ({ onPress: o.onPress, text: o.text })),
		{ style: "cancel" as const, text: "Cancel" },
	]);
}

export function reportKit(kit: ShelfKit, then?: () => void) {
	const done = () =>
		Alert.alert(
			"Thanks for telling us",
			"A person at Xolace will read it. The maker isn't told who reported it.",
			[
				{ text: "Keep seeing it" },
				{
					onPress: () => {
						hideKit(kit.id);
						then?.();
					},
					text: "Hide it from me",
				},
			]
		);
	sheet(
		"What's wrong with this kit?",
		[
			"It could hurt someone",
			"It gives medical advice",
			"It's about a real person",
			"Selling something or spam",
			"Something else",
		].map((text) => ({ onPress: done, text }))
	);
}

export function confirmBlock(kit: ShelfKit, then?: () => void) {
	if (kit.maker.kind !== "user") {
		return;
	}
	const who = kit.maker.name;
	Alert.alert(
		`Block ${who}?`,
		`You won't see ${who}'s kits on the shelf or from a link. Kits of theirs you installed stay yours. ${who} isn't told.`,
		[
			{ style: "cancel", text: "Cancel" },
			{
				onPress: () => {
					blockMaker(makerKey(kit.maker));
					then?.();
				},
				style: "destructive",
				text: "Block",
			},
		]
	);
}

/** The kit page's ⋯ menu. */
export function kitMenu(kit: ShelfKit, onGone: () => void) {
	const options = [
		{
			onPress: () => Alert.alert("Send a link", "Opens the share sheet."),
			text: "Send a link",
		},
		{
			onPress: () =>
				Alert.alert("Remix", "Opens the kit maker from this kit (#1191)."),
			text: "Make your own from this",
		},
		{
			destructive: true,
			onPress: () => reportKit(kit, onGone),
			text: "Report",
		},
	];
	if (kit.maker.kind === "user") {
		options.push({
			destructive: true,
			onPress: () => confirmBlock(kit, onGone),
			text: `Block ${kit.maker.name}`,
		});
	}
	sheet(kit.name, options);
}

export function SafetyFooter() {
	const danger = useTokenColor("danger-ink");
	return (
		<View className="gap-2 border-border border-t pt-4">
			<AppText color="muted" variant="footnote">
				{SHELF_COPY.disclaimer}
			</AppText>
			<PressScale
				className="flex-row items-center gap-1.5"
				onPress={() => router.push("/crisis-resources")}
			>
				<Icon
					color={danger}
					name={{ android: "sos", ios: "cross.case.fill" }}
					size={14}
				/>
				<AppText color="dangerInk" variant="footnote" weight="semibold">
					{SHELF_COPY.crisis}
				</AppText>
			</PressScale>
		</View>
	);
}
