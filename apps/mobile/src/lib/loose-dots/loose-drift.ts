import { Platform } from "react-native";
import { makeMutable } from "react-native-reanimated";
import { GATHERED, LOOSE_BOX } from "./loose-dots";

/**
 * Seconds the launch cover's dots have been drifting. Only the cover moves it; the first
 * run reads it, to set its own dots off from where the cover's are.
 */
export const looseDrift = makeMutable(0);

/** How big the still picture is drawn, and the cloud's scale in it. */
export const STILL_BOX = Platform.OS === "android" ? GATHERED.box : LOOSE_BOX;
export const STILL_SCALE = STILL_BOX / LOOSE_BOX;
