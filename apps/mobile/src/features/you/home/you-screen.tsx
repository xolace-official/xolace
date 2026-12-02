import Settings from "@expo/material-symbols/settings.xml";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { View } from "react-native";
import { Tabs } from "react-native-collapsible-tab";
import { Loading } from "@/components/shared/loading";
import { PiecesList } from "@/features/pieces-prototype/pieces-home";
import { useVariant } from "@/features/pieces-prototype/variant-store";
import { COPY } from "@/features/you/copy";
import { FollowUpsTab } from "@/features/you/home/follow-ups/follow-ups-tab";
import { YouHeader } from "@/features/you/home/header/you-header";
import { YouSkeleton } from "@/features/you/home/header/you-skeleton";
import { InsightsTab } from "@/features/you/home/insights/insights-tab";
import { FreezeTip } from "@/features/you/home/streak/freeze-tip";
import { YouTabBar } from "@/features/you/home/tabs/you-tab-bar";
import { useYouHome } from "@/features/you/home/you-data";
import { headerLoaded } from "@/features/you/home/you-model";
import { useYouUi, type YouTab } from "@/features/you/home/you-ui";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";

const INSIGHTS: YouTab = "insights";
const FOLLOW_UPS: YouTab = "follow-ups";
// The screen draws under the bar on both platforms (the header's own band covers it once
// scrolled). Android's bar is opaque unless told otherwise, which pushed the page down a bar's
// height on top of the bar's height the header already leaves.
const CLEAR_BAR =
	process.env.EXPO_OS === "android"
		? {
				headerStyle: { backgroundColor: "transparent" },
				headerTransparent: true,
			}
		: null;

export function YouScreen() {
	const header = useHeaderOptions("small");
	const headerHeight = useHeaderHeight();
	const { state, actions } = useYouHome();
	const { startTab, tabs } = useYouUi();
	const page = useTokenColor("background");
	const variant = useVariant(); // PROTOTYPE #987

	return (
		<View className="flex-1 bg-background">
			<Stack.Screen
				options={{
					...header,
					...CLEAR_BAR,
					headerBackVisible: false,
					headerShown: true,
					headerTitle: "",
				}}
			/>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					accessibilityLabel={COPY.screen.settings}
					icon={process.env.EXPO_OS === "ios" ? "gearshape" : Settings}
					onPress={actions.openSettings}
				/>
			</Stack.Toolbar>

			{headerLoaded(state) ? null : (
				<Loading className="flex-1 justify-center">
					<YouSkeleton />
				</Loading>
			)}
			{headerHeight > 0 && headerLoaded(state) ? (
				<Tabs.Container
					// Solid: a tab keeps its own offset, so its content can sit under the expanded header.
					headerBackgroundColor={page}
					initialTabName={startTab}
					key={variant}
					minHeaderHeight={headerHeight}
					ref={tabs}
					renderHeader={() => <YouHeader topBarHeight={headerHeight} />}
					renderTabBar={(props) => (
						<YouTabBar
							{...props}
							badges={{ [FOLLOW_UPS]: state.followUps.waiting }}
						/>
					)}
				>
					<Tabs.Tab label={COPY.screen.tabs.insights} name={INSIGHTS}>
						<InsightsTab minHeader={headerHeight} />
					</Tabs.Tab>
					<Tabs.Tab label={COPY.screen.tabs.followUps} name={FOLLOW_UPS}>
						<FollowUpsTab />
					</Tabs.Tab>
					{/* PROTOTYPE #987 (variant C): your pieces live on You. */}
					{variant === "C" ? (
						<Tabs.Tab label="Pieces" name="pieces">
							<Tabs.ScrollView
								contentContainerStyle={{ paddingBottom: 140, paddingTop: 12 }}
							>
								<PiecesList />
							</Tabs.ScrollView>
						</Tabs.Tab>
					) : null}
				</Tabs.Container>
			) : null}

			<FreezeTip />
		</View>
	);
}
