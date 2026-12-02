import { ScopedTheme, type ThemeName } from "uniwind";
import { PLUS_CREDITS_ACTIONS } from "@/features/settings/plus-credits/dev/fixtures";
import {
	type PlusCredits,
	PlusCreditsProvider,
} from "@/features/settings/plus-credits/plus-credits-data";
import { PlusCreditsScreen } from "@/features/settings/plus-credits/plus-credits-screen";

export function FixturePlusCredits({
	state,
	theme,
}: {
	state: PlusCredits["state"];
	theme?: ThemeName;
}) {
	const screen = (
		<PlusCreditsProvider value={{ actions: PLUS_CREDITS_ACTIONS, state }}>
			<PlusCreditsScreen />
		</PlusCreditsProvider>
	);
	return theme ? <ScopedTheme theme={theme}>{screen}</ScopedTheme> : screen;
}
