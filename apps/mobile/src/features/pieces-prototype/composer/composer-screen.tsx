// PROTOTYPE (#986): the full-screen composer route, three variants + a dev switcher. Throwaway.
import { Stack } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import {
	cycle,
	SCENARIOS,
	setScenario,
	setVariant,
	useComposerState,
	VARIANTS,
} from "./store";
import { VariantA } from "./variant-a-thread";
import { VariantB } from "./variant-b-page";
import { VariantC } from "./variant-c-sections";

const TITLES = { A: "Make", B: "New piece", C: "New piece" } as const;

export function ComposerScreen() {
	const { variant } = useComposerState();
	const header = useHeaderOptions();
	return (
		<View className="flex-1">
			<Stack.Screen
				options={{
					...header,
					headerRight: __DEV__ ? () => <ComposerSwitcher /> : undefined,
					headerShown: true,
					title: TITLES[variant],
				}}
			/>
			{variant === "A" ? <VariantA key="A" /> : null}
			{variant === "B" ? <VariantB key="B" /> : null}
			{variant === "C" ? <VariantC key="C" /> : null}
		</View>
	);
}

function ComposerSwitcher() {
	const { variant, scenario } = useComposerState();
	const page = useTokenColor("background");
	if (!__DEV__) {
		return null;
	}
	const name = VARIANTS.find((v) => v.key === variant)?.name;
	const sName = SCENARIOS.find((s) => s.key === scenario)?.name;
	return (
		<View
			className="flex-row items-center gap-1 rounded-full border-2 border-accent bg-foreground px-1.5 py-0.5"
			testID="composer-switcher"
		>
			<PressScale
				accessibilityLabel="Previous variant"
				className="p-2"
				onPress={() => setVariant(cycle(VARIANTS, variant, -1))}
			>
				<Icon color={page} name="chevron.left" size={12} weight="bold" />
			</PressScale>
			<AppText color="background" variant="caption" weight="bold">
				{`${variant} · ${name}`}
			</AppText>
			<PressScale
				accessibilityLabel="Next variant"
				className="p-2"
				onPress={() => setVariant(cycle(VARIANTS, variant, 1))}
			>
				<Icon color={page} name="chevron.right" size={12} weight="bold" />
			</PressScale>
			<View className="mx-1 h-4 w-px bg-background/40" />
			<PressScale
				accessibilityLabel="Next outcome"
				className="flex-row items-center gap-1 py-2 pr-2"
				onPress={() => setScenario(cycle(SCENARIOS, scenario, 1))}
			>
				<Icon color={page} name="dice" size={12} />
				<AppText color="background" variant="caption" weight="bold">
					{sName}
				</AppText>
			</PressScale>
		</View>
	);
}
