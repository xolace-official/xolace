import type { DevState } from "@/dev/dev-state";
import { TEAM_KIT } from "../../dev/fixtures";
import { EditItemProvider } from "../edit-item-data";
import type { EditItemState } from "../edit-item-model";
import { EditItemScreen } from "../edit-item-screen";

const PAGE = { headerShown: true, title: "Edit item" };

function FixtureEditItem({ at }: { at: number }) {
	const item = TEAM_KIT.items[at];
	const state: EditItemState = item
		? { item, kitId: "kit", phase: "ready", saving: false }
		: { phase: "closed" };
	return (
		<EditItemProvider
			value={{
				actions: { cancel: () => undefined, save: () => undefined },
				state,
			}}
		>
			<EditItemScreen />
		</EditItemProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-edit-item",
		options: PAGE,
		Screen: () => <FixtureEditItem at={1} />,
		title: "Edit a kit's item: a plain one",
	},
	{
		id: "kit-edit-item-content",
		options: PAGE,
		Screen: () => <FixtureEditItem at={0} />,
		title: "Edit a kit's item: an exercise keeps its name",
	},
	{
		id: "kit-edit-item-closed",
		options: PAGE,
		Screen: () => <FixtureEditItem at={-1} />,
		title: "Edit a kit's item: no longer in their kit",
	},
];
