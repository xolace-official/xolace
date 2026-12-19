// PROTOTYPE (#1191): rough parts the three makers share. Throwaway.
import { router } from "expo-router";
import { ActionSheetIOS, Alert, Platform, TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { LinearGradient } from "@/components/shared/styled";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";
import {
	COVERS,
	KIND_ICON,
	KIND_LABEL,
	type MakePath,
	type ProtoDraft,
	type ProtoItem,
	XOLACE_CONTENT,
} from "./fixtures";
import { saveKit } from "./variant-store";

export const openMaker = (from: MakePath) => {
	playSoftPress();
	router.push({ params: { from }, pathname: "/kits-prototype-make" });
};

export const finishKit = (kit: ProtoDraft) => {
	saveKit(kit);
	router.dismiss();
	setTimeout(() => router.push("/kits-prototype-saved"), 350);
};

export function KitCover({ cover, size }: { cover: number; size: number }) {
	const [a, b] = useTokenColors(COVERS[cover % COVERS.length]);
	const ink = useTokenColor("foreground");
	return (
		<LinearGradient
			className="items-center justify-center border-continuous"
			colors={[a, b]}
			end={{ x: 1, y: 1 }}
			start={{ x: 0, y: 0 }}
			style={{ borderRadius: size * 0.24, height: size, width: size }}
		>
			<Icon
				color={ink}
				name={{ android: "stacks", ios: "square.stack.3d.up" }}
				size={size * 0.38}
			/>
		</LinearGradient>
	);
}

export function Chip({
	label,
	on,
	onPress,
}: {
	label: string;
	on?: boolean;
	onPress: () => void;
}) {
	return (
		<PressScale
			className={cn(
				"rounded-full border px-3.5 py-2",
				on ? "border-accent bg-accent-wash" : "border-border bg-surface"
			)}
			onPress={onPress}
		>
			<AppText
				color={on ? "accentInk" : "foreground"}
				variant="callout"
				weight={on ? "semibold" : "regular"}
			>
				{label}
			</AppText>
		</PressScale>
	);
}

export function KindIcon({
	item,
	size = 18,
}: {
	item: ProtoItem;
	size?: number;
}) {
	const ink = useTokenColor("accent-ink");
	return (
		<View
			className="items-center justify-center rounded-tile bg-accent-wash"
			style={{ height: size * 2, width: size * 2 }}
		>
			<Icon color={ink} name={KIND_ICON[item.kind]} size={size} />
		</View>
	);
}

export function actionLine(item: ProtoItem): string {
	if (item.action?.type === "timer") {
		return `${item.action.minutes}-minute timer`;
	}
	if (item.action?.type === "reachOut") {
		return `Reach out: ${item.action.slot}`;
	}
	return KIND_LABEL[item.kind];
}

export function ItemLine({
	item,
	right,
}: {
	item: ProtoItem;
	right?: React.ReactNode;
}) {
	return (
		<View className="flex-row items-center gap-3 py-2">
			<KindIcon item={item} />
			<View className="flex-1">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{item.name}
				</AppText>
				<AppText color="muted" numberOfLines={1} variant="footnote">
					{item.whenToUse}
				</AppText>
			</View>
			{right}
		</View>
	);
}

/** Applies a flag's suggestion; a "names someone" fix also turns the action into a slot. */
export function applyFlag(item: ProtoItem): ProtoItem {
	if (!item.flag) {
		return item;
	}
	const fixed = {
		...item,
		[item.flag.field]: item.flag.suggestion,
		flag: undefined,
	};
	if (item.flag.why === "names-someone") {
		fixed.action = { slot: "Someone who makes you laugh", type: "reachOut" };
		fixed.steps = ["Call, don't text", "Ask about their day first"];
	}
	return fixed;
}

export function Field({
	value,
	onChange,
	placeholder,
	big,
}: {
	value: string;
	onChange: (v: string) => void;
	placeholder: string;
	big?: boolean;
}) {
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	return (
		<TextInput
			multiline={!big}
			onChangeText={onChange}
			placeholder={placeholder}
			placeholderTextColor={muted}
			style={{ color: fg, fontSize: big ? 24 : 16, paddingVertical: 4 }}
			value={value}
		/>
	);
}

const ADDABLE: ProtoItem[] = [
	...XOLACE_CONTENT,
	{
		action: { minutes: 5, type: "timer" },
		drafted: false,
		howToTell: "",
		key: "new-plain",
		kind: "plain",
		name: "New step",
		steps: [],
		whenToUse: "",
	},
];

/** The add-an-item menu every variant shares. */
const MAKE_A_PIECE =
	"Opens Make, prefilled from the kit's \u201cfor when\u2026\u201d line. Asks for consent to put your piece in a shared kit. Link-shared kits only until ElevenLabs clears the shelf.";

/**
 * The add-an-item menu every variant shares: a native action sheet on iOS. With
 * onWriteOwn, "Your own step" opens the item sheet instead of adding a blank step.
 */
export function pickItemToAdd(
	onPick: (item: ProtoItem) => void,
	onWriteOwn?: (item: ProtoItem) => void
) {
	const fresh = (key: string) => {
		const found = ADDABLE.find((i) => i.key === key);
		return found ? { ...found, key: `${found.key}-${Date.now()}` } : null;
	};
	const choices: { key: string; text: string }[] = [
		{ key: "new-plain", text: "Your own step" },
		{ key: "x-reset", text: "An exercise" },
		{ key: "x-vent", text: "A vent" },
		{ key: "x-reflect", text: "A reflection" },
		{ key: "x-read", text: "A Lantern read" },
		{ key: "x-xolacer", text: "A Xolacer by specialty" },
		{ key: "piece", text: "Make a piece for this kit" },
	];
	const choose = (key: string) => {
		if (key === "piece") {
			Alert.alert("Make a piece for this kit", MAKE_A_PIECE);
			return;
		}
		const item = fresh(key);
		if (!item) {
			return;
		}
		if (key === "new-plain" && onWriteOwn) {
			onWriteOwn({
				...item,
				action: undefined,
				howToTell: "",
				name: "",
				whenToUse: "",
			});
			return;
		}
		onPick(item);
	};
	if (Platform.OS === "ios") {
		ActionSheetIOS.showActionSheetWithOptions(
			{
				cancelButtonIndex: choices.length,
				options: [...choices.map((c) => c.text), "Cancel"],
				title: "Add to this kit",
			},
			(i) => {
				const c = choices[i];
				if (c) {
					choose(c.key);
				}
			}
		);
		return;
	}
	Alert.alert("Add to this kit", undefined, [
		...choices
			.slice(0, 2)
			.map((c) => ({ onPress: () => choose(c.key), text: c.text })),
		{ style: "cancel" as const, text: "Cancel" },
	]);
}
