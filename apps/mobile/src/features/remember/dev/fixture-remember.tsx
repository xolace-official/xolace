import type { RememberScreenData } from "@/features/remember/remember-data";
import { RememberProvider } from "@/features/remember/remember-data";
import { RememberScreen } from "@/features/remember/remember-screen";
import { REMEMBER_ACTIONS } from "./fixtures";

export function FixtureRemember({
	state,
}: {
	state: RememberScreenData["state"];
}) {
	return (
		<RememberProvider value={{ actions: REMEMBER_ACTIONS, state }}>
			<RememberScreen />
		</RememberProvider>
	);
}
