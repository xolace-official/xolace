import { ScopedTheme, type ThemeName } from "uniwind";
import { WIDGET_SETUP_ACTIONS } from "@/features/settings/widget/dev/fixtures";
import {
	type WidgetSetup,
	WidgetSetupProvider,
} from "@/features/settings/widget/widget-setup-data";
import { WidgetSetupScreen } from "@/features/settings/widget/widget-setup-screen";

export function FixtureWidgetSetup({
	state,
	theme,
}: {
	state: WidgetSetup["state"];
	theme?: ThemeName;
}) {
	const screen = (
		<WidgetSetupProvider value={{ actions: WIDGET_SETUP_ACTIONS, state }}>
			<WidgetSetupScreen />
		</WidgetSetupProvider>
	);
	return theme ? <ScopedTheme theme={theme}>{screen}</ScopedTheme> : screen;
}
