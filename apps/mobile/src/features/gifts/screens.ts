import { fitSheet, type RootScreen } from "@/lib/root-screen";

/** The claim sheet (#1025) sits over whatever opened it: Settings › Claim a gift, or a gift link (#1027). */
export const giftsScreens: readonly RootScreen[] = [
	{
		name: "gift/[code]",
		options: (context) => ({ ...fitSheet(context), headerShown: false }),
	},
];
