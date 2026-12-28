import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef } from "react";
import {
	ActivityIndicator,
	ScrollView,
	type ScrollViewInstance,
	View,
} from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { KIT_PAGE } from "./copy";
import { KitFooter } from "./footer/kit-footer";
import { HowItsGoing } from "./going/how-its-going";
import { ItemCards } from "./items/item-cards";
import { useKitPageScreen } from "./kit-page-data";
import { MakerCard } from "./maker/maker-card";
import { ShareCare } from "./share/share-care";
import { BackOverSheet } from "./top/back-over-sheet";
import { DelistedNote } from "./top/delisted-note";
import { HeldBackNote } from "./top/held-back-note";
import { KitMenu } from "./top/kit-menu";
import { KitTop } from "./top/kit-top";
import { NewVersionNote } from "./top/new-version-note";
import { NothingLeftNote } from "./top/nothing-left-note";
import { ReviewNote } from "./top/review-note";
import { TakenDownNote } from "./top/taken-down-note";
import { UnsentNote } from "./top/unsent-note";

/**
 * A support kit's page. Add and Share sit in the top block; the ⋯ menu sends
 * its link too, removes their copy (#1236) and reports it (#1247). `item`: the
 * one it opens at, for an item Xolace offered (#1251).
 */
export function KitPageScreen({ item }: { item?: string }) {
	const { fix, share, state } = useKitPageScreen();
	const headerHeight = useHeaderHeight();
	const scroll = useRef<ScrollViewInstance>(null);
	/** Moved to `item` once: a later layout leaves the page where they scrolled. */
	const atItem = useRef<boolean>(false);
	const header = (
		<>
			<Stack.Screen options={{ ...useHeaderOptions("small"), title: "" }} />
			<BackOverSheet />
		</>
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
			<View className="flex-1 items-center justify-center bg-background px-10">
				{header}
				<AppText center variant="headline">
					{KIT_PAGE.closed}
				</AppText>
			</View>
		);
	}
	return (
		<View className="flex-1 bg-background">
			{header}
			<KitMenu />
			<ScrollView
				contentContainerClassName="gap-8 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
				ref={scroll}
				testID="kit-page"
			>
				<KitTop />
				<HowItsGoing />
				<TakenDownNote />
				<DelistedNote />
				<HeldBackNote />
				<NothingLeftNote />
				<ReviewNote />
				<UnsentNote />
				<NewVersionNote />
				{state.takenDown ? null : (
					<View
						onLayout={({ nativeEvent }) => {
							if (item && !atItem.current) {
								atItem.current = true;
								scroll.current?.scrollTo({
									animated: false,
									y: nativeEvent.layout.y - headerHeight,
								});
							}
						}}
					>
						<ItemCards start={item} />
					</View>
				)}
				<MakerCard />
				<KitFooter />
			</ScrollView>
			<ShareCare share={share} />
			<ShareCare share={fix} />
		</View>
	);
}
