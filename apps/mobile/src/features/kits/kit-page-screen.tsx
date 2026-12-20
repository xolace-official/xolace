import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { KIT_PAGE } from "./copy";
import { KitFooter } from "./footer/kit-footer";
import { ItemCards } from "./items/item-cards";
import { useKitPageScreen } from "./kit-page-data";
import { MakerCard } from "./maker/maker-card";
import { KitTop } from "./top/kit-top";

/**
 * A support kit's page. Add, Share and the ⋯ menu arrive with installing (#1234)
 * and sharing (#1240); reports with #1247.
 */
export function KitPageScreen() {
	const { state } = useKitPageScreen();
	const header = (
		<Stack.Screen options={{ ...useHeaderOptions("small"), title: "" }} />
	);

	if (state.phase === "loading") {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				{header}
				<Loading>
					<ActivityIndicator accessibilityLabel={KIT_PAGE.loading} />
				</Loading>
			</View>
		);
	}
	if (state.phase === "closed") {
		return (
			<View className="flex-1 items-center justify-center gap-2 bg-background px-10">
				{header}
				<AppText center variant="headline">
					{KIT_PAGE.closed.title}
				</AppText>
				<AppText center color="muted" variant="callout">
					{KIT_PAGE.closed.body}
				</AppText>
			</View>
		);
	}
	return (
		<View className="flex-1 bg-background">
			{header}
			<ScrollView
				contentContainerClassName="gap-8 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
			>
				<KitTop />
				<ItemCards />
				<MakerCard />
				<KitFooter />
			</ScrollView>
		</View>
	);
}
