import { ActionSheetIOS } from "react-native";
import { MAKE_KIT } from "../copy";
import { useMakeKitScreen } from "../make-data";
import { AddFace } from "./add-face";
import { ADDABLE } from "./addable";

/** Opens the system action sheet of what can go in a kit. */
export function AddButton() {
	const { actions } = useMakeKitScreen();
	const { cancel, menu, title } = MAKE_KIT.add;
	const open = () =>
		ActionSheetIOS.showActionSheetWithOptions(
			{
				cancelButtonIndex: ADDABLE.length,
				options: [...ADDABLE.map((what) => menu[what]), cancel],
				title,
			},
			(at) => {
				const what = ADDABLE[at];
				if (what) {
					actions.add(what);
				}
			}
		);
	return <AddFace onPress={open} />;
}
