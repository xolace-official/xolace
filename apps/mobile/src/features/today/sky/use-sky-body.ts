import { useWindowDimensions } from "react-native";
import { useScheme } from "@/design/scheme";
import { useToday } from "../today-data";
import { skyBody } from "./sky-model";

/** Today's sun or moon where it is on the screen now, with the page at its top. */
export function useSkyBody() {
	const { state } = useToday();
	const { width } = useWindowDimensions();
	return skyBody(state.phase, useScheme() === "dark", width);
}
