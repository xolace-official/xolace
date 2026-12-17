import type { ChoiceProps } from "@/components/shared/choice-props";
import { CountryAppMenu } from "@/components/shared/country-app-menu";

/** Which country's lines (iOS: `country-menu.ios.tsx`). */
export function CountryMenu<T extends string>(props: ChoiceProps<T>) {
	return <CountryAppMenu {...props} />;
}
