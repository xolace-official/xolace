import CloseIcon from "@expo/material-symbols/close.xml";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import {
	ActivityIndicator,
	ScrollView,
	type TextInstance,
	View,
} from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { FooterButton } from "../asking/footer-button";
import { COPY } from "../copy";
import { Quiet } from "../small-sheet";
import { REPORT } from "./copy";
import { useReportScreen } from "./report-data";
import { ReportForm } from "./report-form";

const IOS = process.env.EXPO_OS === "ios";

/** Over a chat, a request or a Xolacer's page: what is wrong, and what happens next. */
export function ReportScreen() {
	const { actions, state } = useReportScreen();
	return (
		<View
			className="flex-1 bg-background"
			{...NO_AUTOCAPTURE}
			testID="chat-report"
		>
			<Stack.Screen options={{ ...useHeaderOptions("small"), title: "" }} />
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button
					accessibilityLabel={REPORT.close}
					icon={IOS ? "xmark" : CloseIcon}
					onPress={actions.close}
				/>
			</Stack.Toolbar>
			{state.phase === "asking" ? <ReportForm {...state} /> : null}
			{state.phase === "loading" ? (
				<View className="flex-1 justify-center">
					<Loading>
						<ActivityIndicator accessibilityLabel={COPY.loading} />
					</Loading>
				</View>
			) : null}
			{state.phase === "gone" ? (
				<Says body={state.body} key="gone" title={state.title}>
					<Quiet
						label={REPORT.close}
						onPress={actions.close}
						testID="report-close"
					/>
				</Says>
			) : null}
			{state.phase === "not held" ? (
				<Says
					body={state.body}
					key={`not held: ${state.title}`}
					title={state.title}
				>
					{state.them ? (
						<FooterButton
							label={REPORT.them(state.them)}
							onPress={actions.reportThem}
							testID="report-them"
						/>
					) : null}
					<Quiet
						label={REPORT.close}
						onPress={actions.close}
						testID="report-close"
					/>
				</Says>
			) : null}
			{state.phase === "sent" ? (
				<Says
					also={state.also}
					body={state.body}
					key="sent"
					title={REPORT.sent.title}
				>
					<FooterButton
						label={REPORT.close}
						onPress={actions.close}
						testID="report-close"
					/>
					<Quiet
						label={COPY.help}
						onPress={actions.openHelp}
						testID="report-help"
					/>
				</Says>
			) : null}
			<BehindHeader />
		</View>
	);
}

/** Before Liquid Glass the header is clear over this form: scrolled words would show through Close. */
function BehindHeader() {
	const height = useHeaderHeight();
	return IOS && !isLiquidGlassAvailable() ? (
		<View
			className="absolute inset-x-0 top-0 bg-background"
			pointerEvents="none"
			style={{ height }}
		/>
	) : null;
}

/** In place of the questions: what became of it, and where to go. A screen reader starts there. */
function Says({
	also,
	body,
	children,
	title,
}: {
	also?: string;
	body?: string;
	children: ReactNode;
	title: string;
}) {
	const heading = useScreenReaderFocus<TextInstance>(true);
	return (
		<ScrollView
			className="flex-1"
			contentContainerClassName="grow justify-center gap-8 px-gutter pt-4 pb-safe-offset-8"
			contentInsetAdjustmentBehavior="automatic"
		>
			<View className="gap-2 px-4">
				<AppText
					accessibilityRole="header"
					center
					ref={heading}
					variant="title"
				>
					{title}
				</AppText>
				{body ? (
					<AppText center color="muted" variant="callout">
						{body}
					</AppText>
				) : null}
				{also ? (
					<AppText center variant="callout" weight="semibold">
						{also}
					</AppText>
				) : null}
			</View>
			<View className="gap-1">{children}</View>
		</ScrollView>
	);
}
