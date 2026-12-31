import { type Href, router } from "expo-router";
import { type ComponentRef, useEffect, useRef } from "react";
import {
	AccessibilityInfo,
	findNodeHandle,
	Pressable,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { useThemeFaces } from "@/design/fonts";
import { REDUCED_FADE_MS } from "@/design/springs";
import { CHAT_V1 } from "@/lib/chat-v1";
import { useHoldsForHelp } from "@/lib/use-holds-for-help";
import { rosterHref } from "@/lib/xolacer-paths";
import { SHEET_MS, SheetFade } from "./sheet-fade";

const RISE = 40;
const BOTTOM = { extra: 8, least: 16 };
const TITLE = { fontSize: 24, letterSpacing: -0.48, lineHeight: 28 } as const;

/** What a care sheet says; each feature words its own body. */
export interface CareCopy {
	body: string;
	breathe: string;
	notNow: string;
	show: string;
	talk: string;
	title: string;
}

/**
 * Words that read as a crisis (letters, pieces #999, a gift's note #1026, a kit #1239): "I hear you.", who
 * to talk to, Sit with this, a Xolacer, or back to what they were writing.
 * `from` is where Sit with this says it goes back to.
 */
export function CareSheet({
	copy: c,
	from,
	open,
	reduced,
	onClose,
}: {
	copy: CareCopy;
	from: "letter" | "piece" | "gift" | "kit_words";
	open: boolean;
	reduced: boolean;
	/** Also as they go to any of the three, so nothing is held open behind them. */
	onClose: () => void;
}) {
	useHoldsForHelp(open);
	const insets = useSafeAreaInsets();
	const faces = useThemeFaces();
	const title = useRef<ComponentRef<typeof AppText>>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: moves screen-reader focus to the title once the sheet has opened.
	useEffect(() => {
		if (!open) {
			return;
		}
		const t = setTimeout(
			() => {
				const tag = title.current ? findNodeHandle(title.current) : null;
				if (typeof tag === "number") {
					AccessibilityInfo.setAccessibilityFocus(tag);
				}
			},
			reduced ? REDUCED_FADE_MS : SHEET_MS
		);
		return () => clearTimeout(t);
	}, [open, reduced]);
	const leave = (to: Href, dismiss = false) => {
		onClose();
		if (dismiss) {
			router.dismissTo(to);
		} else {
			router.push(to);
		}
	};
	return (
		<View
			accessibilityViewIsModal={open}
			className="absolute inset-0"
			pointerEvents={open ? "box-none" : "none"}
		>
			<SheetFade className="absolute inset-0" on={open} reduced={reduced}>
				<Pressable
					accessibilityElementsHidden
					className="flex-1 bg-scrim"
					importantForAccessibility="no-hide-descendants"
					onPress={onClose}
				/>
			</SheetFade>
			<SheetFade
				className="absolute right-0 bottom-0 left-0 gap-3 rounded-t-[28px] border-continuous bg-surface px-4.5 pt-6 shadow-card"
				on={open}
				reduced={reduced}
				rise={RISE}
				style={{
					paddingBottom: Math.max(insets.bottom, BOTTOM.least) + BOTTOM.extra,
				}}
			>
				<AppText
					accessibilityRole="header"
					ref={title}
					style={{ ...TITLE, fontFamily: faces["display-bold"] }}
					variant="title"
				>
					{c.title}
				</AppText>
				<AppText color="muted" variant="callout">
					{c.body}
				</AppText>
				<GlassButton
					className="min-h-14 items-center justify-center rounded-full px-4"
					onPress={() => leave("/crisis-resources")}
					testID="care-show"
				>
					<AppText color="background" variant="body" weight="semibold">
						{c.show}
					</AppText>
				</GlassButton>
				<Quiet
					label={c.breathe}
					onPress={() =>
						leave({ params: { from }, pathname: "/sit-with-this" })
					}
					testID="care-breathe"
				/>
				<Quiet
					label={c.talk}
					onPress={() =>
						leave(rosterHref(CHAT_V1 ? { writing: "1" } : {}), !CHAT_V1)
					}
					testID="care-talk"
				/>
				<PressScale
					accessibilityRole="button"
					className="min-h-11 items-center justify-center"
					onPress={onClose}
					testID="care-not-now"
				>
					<AppText color="muted" variant="callout" weight="medium">
						{c.notNow}
					</AppText>
				</PressScale>
			</SheetFade>
		</View>
	);
}

function Quiet({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			className="min-h-12 items-center justify-center rounded-full bg-surface-secondary px-4"
			onPress={onPress}
			testID={testID}
		>
			<AppText variant="callout" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}
