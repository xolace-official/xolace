import { usePathname } from "expo-router";
import { REQUIRED_UPDATE_HELP_PATH } from "./required-update-model";

/** Crisis lines opened from "Update to continue" are on screen. */
export const useOnUpdateHelp = (): boolean =>
	usePathname() === REQUIRED_UPDATE_HELP_PATH;
