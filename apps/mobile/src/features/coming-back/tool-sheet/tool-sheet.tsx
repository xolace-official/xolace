import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { Presets } from "react-native-pulsar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { TOOL_SHEET } from "../copy";
import { sentence, toolTitle } from "../next-step-model";
import { useToolSheet } from "./tool-sheet-data";

const SHEET_BOTTOM = 18;
const LABEL = { fontSize: 12.5 } as const;
const BODY = { fontSize: 16, lineHeight: 22 } as const;
/** The most of the screen the tool takes before it scrolls, on a tall screen. */
const TOOL_MAX_SHARE = 0.55;
/**
 * What the sheet can't use above its content: the gap the form sheet leaves
 * under the status bar, its grabber, and the content's top padding and gap.
 */
const SHEET_CHROME = 96;
/** The buttons' height before they're measured: the CTA, the link, their gaps. */
const ACTIONS_GUESS = 120;
/** The least of the tool that shows, scrolling, on the shortest window. */
const TOOL_MIN = 96;

/**
 * How tall the tool may grow before it scrolls: its share of a tall screen,
 * and never more than leaves room for the buttons, measured at the text size
 * in use, so I'll do it and Not now stay on the sheet.
 */
function toolMaxHeight(
	window: number,
	insets: { bottom: number; top: number },
	actions: number
): number {
	const room =
		window -
		insets.top -
		SHEET_CHROME -
		actions -
		Math.max(insets.bottom, SHEET_BOTTOM);
	return Math.max(TOOL_MIN, Math.min(window * TOOL_MAX_SHARE, room));
}

/**
 * Their own tool, as they told it (#1108): when it helps, what they did,
 * how they'll know, and their words. I'll do it keeps it as used now.
 */
export function ToolSheetView() {
	const insets = useSafeAreaInsets();
	const { height } = useWindowDimensions();
	const { state, actions } = useToolSheet();
	const [actionsHeight, setActionsHeight] = useState(ACTIONS_GUESS);
	const { tool } = state;
	const pad = { paddingBottom: Math.max(insets.bottom, SHEET_BOTTOM) } as const;
	if (!tool && state.loading) {
		return (
			<View
				className="min-h-60 justify-center"
				style={pad}
				testID="check-in-tool-sheet"
			>
				<Loading>{null}</Loading>
			</View>
		);
	}
	if (!tool) {
		// Gone while open (memory turned off elsewhere): nothing of it shows.
		return (
			<View
				className="min-h-60 justify-center gap-4 px-6 pt-7"
				style={pad}
				testID="check-in-tool-sheet"
			>
				<AppText
					accessibilityLiveRegion="polite"
					className="text-center"
					color="muted"
					testID="check-in-tool-unavailable"
					variant="body"
				>
					{TOOL_SHEET.unavailable}
				</AppText>
				<SheetLink
					label={TOOL_SHEET.unavailableClose}
					onPress={actions.notNow}
					testID="check-in-tool-close"
				/>
			</View>
		);
	}
	return (
		<View className="gap-4 pt-7" style={pad} testID="check-in-tool-sheet">
			<ScrollView
				className="grow-0"
				contentContainerClassName="gap-4 px-6"
				style={{ maxHeight: toolMaxHeight(height, insets, actionsHeight) }}
			>
				<AppText accessibilityRole="header" variant="title" weight="semibold">
					{toolTitle(tool)}
				</AppText>
				<Part label={TOOL_SHEET.whenToUse}>{sentence(tool.whenToUse)}</Part>
				{tool.steps.length > 0 ? (
					<View className="gap-1.5">
						<Label>{TOOL_SHEET.steps}</Label>
						{tool.steps.map((step, i) => (
							<View className="flex-row gap-2.5" key={`${i}-${step}`}>
								<AppText
									className="w-5"
									color="subtle"
									style={BODY}
									variant="body"
								>
									{`${i + 1}.`}
								</AppText>
								<AppText className="flex-1" style={BODY} variant="body">
									{step}
								</AppText>
							</View>
						))}
					</View>
				) : null}
				{tool.howToTell ? (
					<Part label={TOOL_SHEET.howToTell}>{sentence(tool.howToTell)}</Part>
				) : null}
				{tool.quote ? (
					<View className="gap-1 rounded-tile bg-surface-secondary px-4 py-3">
						<Label>{TOOL_SHEET.quote}</Label>
						<AppText italic style={BODY} variant="body">
							{`“${tool.quote}”`}
						</AppText>
					</View>
				) : null}
			</ScrollView>
			<View
				className="mt-2 gap-2 px-6"
				onLayout={(e) => setActionsHeight(e.nativeEvent.layout.height)}
			>
				<View testID="check-in-tool-start">
					<CtaButton
						busy={state.starting}
						dimWhenDisabled={false}
						disabled={state.starting}
						label={TOOL_SHEET.start}
						onPress={actions.start}
					/>
				</View>
				<SheetLink
					label={TOOL_SHEET.notNow}
					onPress={actions.notNow}
					testID="check-in-tool-not-now"
				/>
			</View>
		</View>
	);
}

function Label({ children }: { children: string }) {
	return (
		<AppText color="subtle" style={LABEL} variant="footnote" weight="semibold">
			{children}
		</AppText>
	);
}

function Part({ label, children }: { label: string; children: string }) {
	return (
		<View className="gap-1">
			<Label>{label}</Label>
			<AppText style={BODY} variant="body">
				{children}
			</AppText>
		</View>
	);
}

function SheetLink({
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
			className="h-12 items-center justify-center"
			haptic={Presets.System.selection}
			onPress={onPress}
			testID={testID}
		>
			<AppText color="muted" variant="body" weight="medium">
				{label}
			</AppText>
		</PressScale>
	);
}
