import type { Id } from "@xolace/backend/dataModel";
import { Stack } from "expo-router";
import type { ComponentType } from "react";
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ProfileSkeleton } from "@/components/shared/skeleton-shapes";
import { useHeaderOptions } from "@/lib/header-options";
import { PROFILE } from "./copy";
import { ProfileFacts } from "./facts";
import { ProfileAura, ProfileHero } from "./hero";
import { XolacerPrimerSheet } from "./primer-sheet";
import { ProfileCta } from "./profile-cta";
import { XolacerBlockDialog, XolacerToolbar } from "./xolacer-chrome";
import { useXolacerScreen } from "./xolacer-data";

/** `px-4`: the page's side padding, which a rail runs past. */
const GUTTER = 16;

export function XolacerScreen({
	Kits,
}: {
	/** Their kits on the shelf (#1246): the kits feature's, handed in by the route. */
	Kits?: ComponentType<{
		gutter: number;
		profileId: Id<"emotional_profiles">;
	}>;
}) {
	const { state, actions } = useXolacerScreen();
	const header = (
		<Stack.Screen options={{ ...useHeaderOptions("small"), title: "" }} />
	);

	if (state.phase === "loading") {
		return (
			<>
				{header}
				<View className="flex-1 bg-background pt-safe-offset-14 pb-safe-or-4">
					<ProfileSkeleton label={PROFILE.loading} />
				</View>
			</>
		);
	}
	if (state.phase === "gone") {
		return (
			<View className="flex-1 items-center justify-center gap-2 bg-background px-10">
				{header}
				<AppText center variant="headline">
					{PROFILE.gone.title}
				</AppText>
				<AppText center color="muted" variant="callout">
					{PROFILE.gone.body}
				</AppText>
			</View>
		);
	}

	return (
		<View className="flex-1 overflow-hidden bg-background">
			{header}
			<ProfileAura />
			<XolacerToolbar />
			<ScrollView
				contentContainerClassName="gap-5 px-4 pb-4"
				contentInsetAdjustmentBehavior="automatic"
			>
				<ProfileHero />
				<ProfileFacts />
				{Kits ? <Kits gutter={GUTTER} profileId={state.id} /> : null}
			</ScrollView>
			<View className="px-4 pt-2">
				<ProfileCta />
			</View>
			<XolacerPrimerSheet
				isConfirming={state.sending}
				isOpen={state.primer !== null}
				onClose={actions.closePrimer}
				onConfirm={state.primer === "gate" ? actions.confirmPrimer : undefined}
			/>
			<XolacerBlockDialog />
		</View>
	);
}
