import {
	type CountryCode,
	isCountryCode,
} from "@xolace/backend/convex/lib/crisisResources";
import { getLocales } from "expo-localization";

export function detectCountry(): CountryCode | null {
	const region = getLocales()[0]?.regionCode;
	return isCountryCode(region) ? region : null;
}
