import { type ComponentRef, useEffect, useRef } from "react";
import {
	AccessibilityInfo,
	BackHandler,
	findNodeHandle,
	Pressable,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { SHEET_MS, SheetFade } from "@/components/shared/sheet-fade";
import { useThemeFaces } from "@/design/fonts";
import { REDUCED_FADE_MS } from "@/design/springs";
import { PIECES_COPY as C } from "../copy";
import { useSectionsSheet } from "./sections-data";

const RISE = 40;
const BOTTOM = { extra: 8, least: 16 };
const TITLE = { fontSize: 22, letterSpacing: -0.44, lineHeight: 26 } as const;

/**
 * What a style is (#1040), behind the info icon on the whole piece and on
 * each part: a sheet of its own over the Sections sheet, with examples to
 * read as the chips they'd become. Got it, or a tap outside, closes it.
 */
export function StyleHint({ reduced }: { reduced: boolean }) {
	const { state, actions } = useSectionsSheet();
	const insets = useSafeAreaInsets();
	const faces = useThemeFaces();
	const title = useRef<ComponentRef<typeof AppText>>(null);
	const { open, partName } = state.hint;
	const hint = C.sectionsSheet.styleHint;
	const says = partName === null ? hint.whole : hint.part;
	// A style for the singing only where there is singing.
	const examples = state.sung ? [...says.examples, says.sung] : says.examples;
	const { closeHint } = actions;
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that moves the screen reader's focus to the hint once it has slid in.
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
	// Android's back closes the hint, not the Sections sheet under it.
	// biome-ignore lint/plugin/no-unreasoned-effect: takes Android's back to close the hint while it's open.
	useEffect(() => {
		if (!open) {
			return;
		}
		const back = BackHandler.addEventListener("hardwareBackPress", () => {
			closeHint();
			return true;
		});
		return () => back.remove();
	}, [open, closeHint]);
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
					onPress={closeHint}
					testID="style-hint-scrim"
				/>
			</SheetFade>
			<SheetFade
				className="absolute right-0 bottom-0 left-0 gap-4 rounded-t-[28px] border-continuous bg-surface px-4.5 pt-6 shadow-card"
				on={open}
				reduced={reduced}
				rise={RISE}
				style={{
					paddingBottom: Math.max(insets.bottom, BOTTOM.least) + BOTTOM.extra,
				}}
			>
				<View className="gap-2">
					<AppText
						accessibilityRole="header"
						ref={title}
						style={{ ...TITLE, fontFamily: faces["display-bold"] }}
						testID="style-hint-title"
						variant="title"
					>
						{partName === null ? hint.whole.title : hint.part.title(partName)}
					</AppText>
					<AppText color="muted" variant="callout">
						{says.body}
					</AppText>
				</View>
				<View className="gap-2">
					<AppText color="subtle" variant="caption" weight="medium">
						{hint.examples}
					</AppText>
					<View className="flex-row flex-wrap gap-2">
						{examples.map((example) => (
							<View
								className="rounded-full bg-surface-secondary px-3 py-1.5"
								key={example}
							>
								<AppText color="muted" variant="footnote">
									{example}
								</AppText>
							</View>
						))}
					</View>
				</View>
				<View className="gap-3">
					{hint.tips.map((tip) => (
						<View className="gap-0.5" key={tip.lead}>
							<AppText variant="footnote" weight="semibold">
								{tip.lead}
							</AppText>
							<AppText color="muted" variant="footnote">
								{tip.rest}
							</AppText>
						</View>
					))}
				</View>
				<GlassButton
					accessibilityRole="button"
					className="min-h-13 items-center justify-center rounded-full px-4"
					onPress={closeHint}
					testID="style-hint-done"
				>
					<AppText color="background" variant="body" weight="semibold">
						{hint.done}
					</AppText>
				</GlassButton>
			</SheetFade>
		</View>
	);
}
