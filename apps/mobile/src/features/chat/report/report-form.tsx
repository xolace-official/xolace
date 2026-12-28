import { CHAT_REPORT_TEXT_MAX_CHARS } from "@xolace/backend/shared";
import { Switch, TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useScheme } from "@/design/scheme";
import { BODY_MAX_SCALE } from "@/design/type";
import { cn } from "@/lib/cn";
import { tap } from "@/lib/haptics";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";
import { useTokenColor } from "@/lib/use-token-color";
import { a11yHidden } from "@/lib/utils";
import { FooterButton } from "../asking/footer-button";
import { COPY } from "../copy";
import { REPORT } from "./copy";
import { type ReportScreenData, useReportScreen } from "./report-data";

type Props = Extract<ReportScreenData["state"], { phase: "asking" }>;
const CHOSEN = {
	android: "check_circle",
	ios: "checkmark.circle.fill",
} as const;
/** The text field's padding and "characters left", at the largest text. */
const UNDER_TEXT = 72;
const OPEN = { android: "radio_button_unchecked", ios: "circle" } as const;

/** What is wrong, whether to block them too, and Send pinned under it. */
export function ReportForm(state: Props) {
	const { actions } = useReportScreen();
	const { block, canSend, line, name, needs, reason, reasons, sending, title } =
		state;
	return (
		<KeyboardForm
			contentClassName="gap-4 px-gutter pt-1 pb-6"
			footer={
				<View className="gap-2">
					<FooterButton
						busy={sending}
						disabled={!canSend}
						label={REPORT.send}
						needs={needs}
						onPress={actions.send}
						testID="report-send"
					/>
					{needs ? (
						<AppText center color="muted" variant="footnote">
							{needs}
						</AppText>
					) : null}
				</View>
			}
			pointerEvents={sending ? "none" : "auto"}
			underField={UNDER_TEXT}
		>
			<View className="gap-2 px-1">
				<AppText accessibilityRole="header" variant="title">
					{title}
				</AppText>
				<AppText color="muted" variant="callout">
					{line}
				</AppText>
			</View>
			<View accessibilityRole="radiogroup" className="gap-2">
				{reasons.map(({ id, label }) => (
					<View className="gap-2" key={id}>
						<Reason
							isChosen={reason === id}
							label={label}
							onPress={() => actions.choose(id)}
							testID={`report-${id}`}
						/>
						{id === "safety_concern" && reason === id ? <Concern /> : null}
						{id === "something_else" && reason === id ? (
							<What {...state} />
						) : null}
					</View>
				))}
			</View>
			{block ? <AlsoBlock {...block} name={name} /> : null}
		</KeyboardForm>
	);
}

function Reason({
	isChosen,
	label,
	onPress,
	testID,
}: {
	isChosen: boolean;
	label: string;
	onPress: () => void;
	testID: string;
}) {
	const accent = useTokenColor("accent-ink");
	const muted = useTokenColor("muted");
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="radio"
			accessibilityState={{ checked: isChosen }}
			className={cn(
				"min-h-12 flex-row items-center gap-3 rounded-row border-[1.5px] bg-surface-secondary px-4 py-2",
				isChosen ? "border-accent" : "border-transparent"
			)}
			haptic={tap}
			onPress={onPress}
			testID={testID}
		>
			<AppText className="flex-1" variant="body">
				{label}
			</AppText>
			<Icon
				color={isChosen ? accent : muted}
				name={isChosen ? CHOSEN : OPEN}
				size={20}
			/>
		</PressScale>
	);
}

/** Someone may be in danger, and nobody at Xolace can go to them. */
function Concern() {
	const { actions } = useReportScreen();
	return (
		<View className="gap-1 px-4 pt-1 pb-2">
			<AppText variant="callout">{REPORT.concern}</AppText>
			<PressScale
				className="min-h-11 justify-center self-start"
				onPress={actions.openHelp}
				testID="report-help"
			>
				<AppText color="dangerInk" variant="body" weight="semibold">
					{COPY.help}
				</AppText>
			</PressScale>
		</View>
	);
}

function What({ left, text }: Pick<Props, "left" | "text">) {
	const { actions } = useReportScreen();
	const scheme = useScheme();
	return (
		<View className="gap-1.5 pt-1">
			<AppText className="px-1" variant="footnote" weight="semibold">
				{REPORT.what}
			</AppText>
			<View className="min-h-24 rounded-row border border-separator bg-surface px-4 py-3">
				<TextInput
					accessibilityHint={left}
					accessibilityLabel={REPORT.what}
					autoFocus
					className="py-0 font-normal text-[17px] text-foreground"
					keyboardAppearance={scheme}
					maxFontSizeMultiplier={BODY_MAX_SCALE}
					maxLength={CHAT_REPORT_TEXT_MAX_CHARS}
					multiline
					onChangeText={actions.write}
					testID="report-text"
					value={text}
				/>
			</View>
			{left ? (
				<AppText
					accessibilityLiveRegion="polite"
					className="px-1"
					color="muted"
					variant="caption"
				>
					{left}
				</AppText>
			) : null}
		</View>
	);
}

function AlsoBlock({
	body,
	name,
	on,
}: NonNullable<Props["block"]> & Pick<Props, "name">) {
	const { actions } = useReportScreen();
	const label = REPORT.alsoBlock(name);
	return (
		<View className="gap-2 rounded-card bg-surface-secondary p-4">
			<View className="flex-row items-center gap-3">
				<View className="flex-1" {...a11yHidden(true)}>
					<AppText variant="body">{label}</AppText>
				</View>
				<Switch
					accessibilityHint={body}
					accessibilityLabel={label}
					ios_backgroundColorClassName="accent-foreground/16"
					onValueChange={actions.block}
					testID="report-block"
					trackColorOffClassName="accent-foreground/16"
					trackColorOnClassName="accent-accent"
					value={on}
				/>
			</View>
			<AppText color="muted" variant="footnote" {...a11yHidden(true)}>
				{body}
			</AppText>
		</View>
	);
}
