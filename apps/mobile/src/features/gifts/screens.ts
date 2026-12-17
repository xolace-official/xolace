import { fitSheet, type RootScreen } from "@/lib/root-screen";

/**
 * The claim sheet (#1025) sits over whatever opened it: Settings › Claim a
 * gift, or a gift link (#1027). "Have a gift code?" asks once after
 * onboarding (#1027); first run has its own copy of that route.
 */
export const giftsScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "gift/[code]",
		options: (context) => ({ ...fitSheet(context), headerShown: false }),
	},
	{
		capture: "follows",
		name: "gift-code",
		options: (context) => ({ ...fitSheet(context), headerShown: false }),
	},
];
