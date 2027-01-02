import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import { KitRail } from "@/components/support-kit/kit-rail";
import type { KitCard } from "@/components/support-kit/support-kit-model";
import { useHeaderOptions } from "@/lib/header-options";
import { SafetyFooter } from "../footer/safety-footer";
import { BackOverSheet } from "../top/back-over-sheet";
import { KIT_SHELF } from "./copy";
import { NeedChips } from "./need-chips";
import { PeekCard, PeekRow } from "./peek-card";
import { useShelfScreen } from "./shelf-data";
import type { Rail } from "./shelf-model";

/** The theme's `px-gutter`, as a number for the rail. */
const GUTTER = 16;

function Waiting() {
	return (
		<Loading>
			<ActivityIndicator accessibilityLabel={KIT_SHELF.loading} />
		</Loading>
	);
}

function Empty() {
	return (
		<EmptyState
			art="basket"
			body={KIT_SHELF.empty.body}
			className="py-6"
			title={KIT_SHELF.empty.title}
		/>
	);
}

/** Under All: the season's pick, from students, from Xolacers and partners, the newest. */
function Rails({ rails }: { rails: readonly Rail[] }) {
	if (rails.length === 0) {
		return <Empty />;
	}
	return rails.map(({ key, kits, title, why }) => (
		<View className="gap-3" key={key}>
			<View className="gap-0.5 px-gutter">
				<AppText accessibilityRole="header" variant="headline">
					{title}
				</AppText>
				{why ? (
					<AppText color="muted" variant="detail">
						{why}
					</AppText>
				) : null}
			</View>
			<KitRail
				Card={PeekCard}
				gutter={GUTTER}
				kits={kits}
				testID={`kits-${key}`}
			/>
		</View>
	));
}

/** Under one need: its kits as a list, in the team's order. */
function NeedList({ kits }: { kits: readonly KitCard[] | undefined }) {
	if (kits === undefined) {
		return <Waiting />;
	}
	return kits.length === 0 ? (
		<Empty />
	) : (
		<View className="gap-1 px-gutter">
			{kits.map((kit, i) => (
				<PeekRow key={kit.id} kit={kit} testID={`kits-need-kit-${i}`} />
			))}
		</View>
	);
}

/** The shelf, from Explore's "See all" and Your kits' "Find a kit" (#1192). */
export function ShelfScreen() {
	const { actions, state } = useShelfScreen();
	const header = (
		<>
			<Stack.Screen
				options={{ ...useHeaderOptions(), title: KIT_SHELF.title }}
			/>
			<BackOverSheet />
		</>
	);
	if (state.phase !== "ready") {
		return (
			<View className="flex-1 items-center justify-center bg-background px-10">
				{header}
				{state.phase === "loading" ? (
					<Waiting />
				) : (
					<AppText center variant="headline">
						{KIT_SHELF.closed}
					</AppText>
				)}
			</View>
		);
	}
	return (
		<>
			{header}
			<ScrollView
				className="flex-1 bg-background"
				contentContainerClassName="gap-7 pt-2 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
				testID="kits-shelf-screen"
			>
				<NeedChips need={state.need} needs={state.needs} />
				{state.need === null ? (
					<Rails rails={state.rails} />
				) : (
					<NeedList kits={state.needKits} />
				)}
				<View className="px-gutter">
					<SafetyFooter onGetHelp={actions.getHelp} />
				</View>
			</ScrollView>
		</>
	);
}
