import { View } from "react-native";
import { Presets } from "react-native-pulsar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { NEXT_STEP, TOOL_SHEET } from "../copy";
import { useToolSheet } from "./tool-sheet-data";

const SHEET_BOTTOM = 18;
const LABEL = { fontSize: 12.5 } as const;
const BODY = { fontSize: 16, lineHeight: 22 } as const;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Their own tool, as they told it (#1108): when it helps, what they did,
 * how they'll know, and their words. I'll do it keeps it as used now.
 */
export function ToolSheetView() {
	const insets = useSafeAreaInsets();
	const { state, actions } = useToolSheet();
	const { tool } = state;
	const pad = { paddingBottom: Math.max(insets.bottom, SHEET_BOTTOM) } as const;
	if (!tool) {
		return (
			<View
				className="min-h-60 justify-center"
				style={pad}
				testID="check-in-tool-sheet"
			>
				{state.loading ? <Loading>{null}</Loading> : null}
			</View>
		);
	}
	return (
		<View className="gap-4 px-6 pt-7" style={pad} testID="check-in-tool-sheet">
			<AppText accessibilityRole="header" variant="title" weight="semibold">
				{tool.name ? cap(tool.name) : NEXT_STEP.tool.unnamed}
			</AppText>
			<Part label={TOOL_SHEET.whenToUse}>{cap(tool.whenToUse)}</Part>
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
				<Part label={TOOL_SHEET.howToTell}>{cap(tool.howToTell)}</Part>
			) : null}
			{tool.quote ? (
				<View className="gap-1 rounded-tile bg-surface-secondary px-4 py-3">
					<Label>{TOOL_SHEET.quote}</Label>
					<AppText italic style={BODY} variant="body">
						{`“${tool.quote}”`}
					</AppText>
				</View>
			) : null}
			<View className="mt-2 gap-2">
				<View testID="check-in-tool-start">
					<CtaButton
						busy={state.starting}
						dimWhenDisabled={false}
						disabled={state.starting}
						label={TOOL_SHEET.start}
						onPress={actions.start}
					/>
				</View>
				<PressScale
					accessibilityRole="button"
					className="h-12 items-center justify-center"
					haptic={Presets.System.selection}
					onPress={actions.notNow}
					testID="check-in-tool-not-now"
				>
					<AppText color="muted" variant="body" weight="medium">
						{TOOL_SHEET.notNow}
					</AppText>
				</PressScale>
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
