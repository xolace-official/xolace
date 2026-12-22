import ArrowBack from "@expo/material-symbols/arrow_back.xml";
import { Stack, useLocalSearchParams } from "expo-router";
import { goBack } from "@/components/shared/back-button";
import { MAKE_KIT } from "@/features/kits/make/copy";
import { MakeKitData } from "@/features/kits/make/make-data";
import { madeFrom } from "@/features/kits/make/make-model";
import { playSoftPress } from "@/lib/haptics";
import { useHeaderOptions } from "@/lib/header-options";

const INDEX_OPTIONS = { title: MAKE_KIT.title };
const SHEET_OPTIONS = { presentation: "pageSheet" } as const;

/**
 * Making a kit: the overview, its four steps, and the page sheets that add or
 * change an item, all over one draft held here. `from` is the way in (their
 * tools unless it says `scratch`, or `remix` with the `kitId` to start from);
 * `prompted` says Xolace offered it.
 */
export default function MakeKitLayout() {
	const { from, kitId, prompted } = useLocalSearchParams<{
		from?: string;
		kitId?: string;
		prompted?: string;
	}>();
	return (
		<MakeKitData
			way={{
				from: madeFrom(from),
				prompted: prompted === "1",
				remixOfKitId: kitId,
			}}
		>
			<Stack screenOptions={useHeaderOptions("small")}>
				<Stack.Screen name="index" options={INDEX_OPTIONS}>
					<Stack.Toolbar placement="left">
						<Stack.Toolbar.Button
							accessibilityLabel="Back"
							icon={process.env.EXPO_OS === "ios" ? "chevron.left" : ArrowBack}
							onPress={() => {
								playSoftPress();
								goBack();
							}}
						/>
					</Stack.Toolbar>
				</Stack.Screen>
				<Stack.Screen name="step" />
				<Stack.Screen name="item" options={SHEET_OPTIONS} />
				<Stack.Screen name="content" options={SHEET_OPTIONS} />
			</Stack>
		</MakeKitData>
	);
}
