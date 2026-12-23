import type { api } from "@xolace/backend/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { inKit, type MakeKit, savedItem } from "./make-model";

type EditingKit = NonNullable<FunctionReturnType<typeof api.kits.make.editing>>;
type VersionArgs = FunctionArgs<typeof api.kits.make.saveVersion>;

/**
 * A kit they made, to change (#1243): what's in it, then their other tools. Its
 * needs are the team's to keep, and its words are looked over when it's sent.
 */
export const kitFromEditing = ({
	coverKey,
	delisted,
	forWhen,
	items,
	name,
	onShelf,
	versionId,
}: EditingKit): MakeKit => ({
	coverKey,
	...(delisted ? { delisted } : {}),
	draftedForWhen: forWhen,
	forWhen,
	from: "edit",
	items: items.map((item) => ({
		...item,
		from: item.itemKey ? "kit" : "yours",
	})),
	name,
	needs: [],
	...(onShelf ? { onShelf } : {}),
	versionId,
	wordsChecked: false,
});

/** The changed kit, as its next version. */
export const versionArgs = (kit: MakeKit, kitId: string): VersionArgs => ({
	coverKey: kit.coverKey,
	forWhen: kit.forWhen,
	items: inKit(kit).map(savedItem),
	kitId,
	name: kit.name,
	// Without one it's refused as `changed`, never saved over a newer version.
	versionId: kit.versionId ?? "",
});
