// PROTOTYPE (#1191): the maker modal; renders the variant the pill picks. Throwaway.
import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import type { MakePath } from "./fixtures";
import { MakeA } from "./make-a";
import { MakeB } from "./make-b";
import { MakeC } from "./make-c";
import { MakeD } from "./make-d";
import { PrototypeSwitcher } from "./switcher";
import { useProto } from "./variant-store";

const TITLE: Record<MakePath, string> = {
	remix: "Remix a kit",
	scratch: "New kit",
	tools: "Make a kit",
};

export function Maker() {
	const { from = "scratch" } = useLocalSearchParams<{ from?: MakePath }>();
	const { variant } = useProto();
	return (
		<View className="flex-1 bg-background">
			<View className="flex-row items-center justify-between px-4 pt-4 pb-2">
				<PressScale onPress={() => router.back()}>
					<AppText color="accent" variant="body">
						Cancel
					</AppText>
				</PressScale>
				<AppText variant="body" weight="semibold">
					{TITLE[from]}
				</AppText>
				<View className="w-14" />
			</View>
			{/* Remount on variant or path change so each starts fresh. */}
			{variant === "A" ? <MakeA from={from} key={`A-${from}`} /> : null}
			{variant === "B" ? <MakeB from={from} key={`B-${from}`} /> : null}
			{variant === "C" ? <MakeC from={from} key={`C-${from}`} /> : null}
			{variant === "D" ? <MakeD from={from} key={`D-${from}`} /> : null}
			<PrototypeSwitcher bottom={8} />
		</View>
	);
}
