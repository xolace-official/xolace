import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { KIT_REPORTING } from "./copy";
import { useReportSheet } from "./report-data";
import {
	HURT_CHOICES,
	REPORT_CHOICES,
	type ReportChoice,
} from "./report-model";

/** The report sheet (#1247): what's wrong, what could hurt someone, then whether to keep seeing it. */
export function ReportScreen() {
	const { actions, state } = useReportSheet();
	return (
		<View
			className="px-gutter pt-8 pb-safe-offset-4"
			{...NO_AUTOCAPTURE}
			testID="kit-report"
		>
			{state.step === "what" ? (
				<Ask
					choices={REPORT_CHOICES}
					leave={{ label: KIT_REPORTING.cancel, onPress: actions.close }}
					title={KIT_REPORTING.title}
				/>
			) : null}
			{state.step === "hurt" ? (
				<Ask
					choices={HURT_CHOICES}
					leave={{ label: KIT_REPORTING.back, onPress: actions.back }}
					title={KIT_REPORTING.hurt.title}
				/>
			) : null}
			{state.step === "sent" ? <Sent /> : null}
		</View>
	);
}

function Ask({
	choices,
	leave,
	title,
}: {
	choices: readonly ReportChoice[];
	leave: { label: string; onPress: () => void };
	title: string;
}) {
	const { actions, state } = useReportSheet();
	return (
		<View className="gap-2">
			<AppText
				accessibilityRole="header"
				center
				className="pb-3"
				variant="headline"
			>
				{title}
			</AppText>
			{choices.map((choice) => (
				<PressScale
					accessibilityRole="button"
					accessibilityState={{ disabled: state.busy }}
					className={cn(
						"min-h-[52px] justify-center rounded-card bg-surface-secondary px-4 py-3",
						state.busy && "opacity-50"
					)}
					disabled={state.busy}
					key={choice.id}
					onPress={() => actions.pick(choice)}
				>
					<AppText variant="body">{choice.label}</AppText>
				</PressScale>
			))}
			<Quiet {...leave} />
		</View>
	);
}

function Sent() {
	const { actions, state } = useReportSheet();
	const { body, hide, keep, title } = KIT_REPORTING.sent;
	return (
		<View className="gap-5">
			<View accessibilityLiveRegion="polite" className="gap-2">
				<AppText accessibilityRole="header" center variant="headline">
					{title}
				</AppText>
				<AppText center color="muted" variant="callout">
					{body}
				</AppText>
			</View>
			<View className="gap-1">
				<CtaButton disabled={state.busy} label={keep} onPress={actions.close} />
				<Quiet disabled={state.busy} label={hide} onPress={actions.hide} />
			</View>
		</View>
	);
}

function Quiet({
	disabled = false,
	label,
	onPress,
}: {
	disabled?: boolean;
	label: string;
	onPress: () => void;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			className="items-center py-3"
			disabled={disabled}
			onPress={onPress}
		>
			<AppText color="muted" variant="callout" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}
