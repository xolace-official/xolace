import { AppMenu } from "@/components/shared/app-menu";
import { MAKE_KIT } from "../copy";
import { useMakeKitScreen } from "../make-data";
import { AddFace } from "./add-face";
import { ADDABLE } from "./addable";

const ITEMS = ADDABLE.map((key) => ({ key, label: MAKE_KIT.add.menu[key] }));

/** Android's twin of the iOS action sheet: a menu of what can go in a kit. */
export function AddButton() {
	const { actions } = useMakeKitScreen();
	return (
		<AppMenu
			align="start"
			items={ITEMS}
			onPick={actions.add}
			placement="top"
			title={MAKE_KIT.add.title}
		>
			<AddFace />
		</AppMenu>
	);
}
