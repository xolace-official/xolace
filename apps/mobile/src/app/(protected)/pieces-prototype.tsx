// PROTOTYPE (#987): "See all" for your pieces. Throwaway.
import { Stack } from "expo-router";
import { COPY } from "@/features/pieces-prototype/fixtures";
import { openComposer } from "@/features/pieces-prototype/parts";
import { PiecesHome } from "@/features/pieces-prototype/pieces-home";
import { useHeaderOptions } from "@/lib/header-options";

export default function PiecesPrototypeRoute() {
	const header = useHeaderOptions();
	return (
		<>
			<Stack.Screen
				options={{ ...header, headerShown: true, title: COPY.allTitle }}
			/>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					accessibilityLabel={COPY.make}
					icon="plus"
					onPress={openComposer}
				/>
			</Stack.Toolbar>
			<PiecesHome showMake={false} />
		</>
	);
}
