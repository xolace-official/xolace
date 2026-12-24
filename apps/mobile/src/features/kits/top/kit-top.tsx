import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { KitPile } from "@/components/support-kit/kit-pile";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import { forLine, makerLine } from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";
import { useReadyKit } from "../kit-page-data";
import { AddControl } from "./add-control";
import { KitFacts } from "./kit-facts";
import { ShareControl } from "./share-control";

const PILE = 148;
const PERSON = { android: "person", ios: "person.fill" } as const;

/** Who made it, as a byline: a small mark, their credit, and what it was remixed from. */
function Byline() {
	const { kit } = useReadyKit();
	const ink = useTokenColor("accent-ink");
	if (!makerLine(kit.maker)) {
		return <RemixLine center kit={kit} />;
	}
	return (
		<View className="items-center gap-1">
			<View className="flex-row items-center gap-2">
				<View className="h-6 w-6 items-center justify-center rounded-full bg-accent-wash">
					<Icon color={ink} name={PERSON} size={11} />
				</View>
				<MakerLine maker={kit.maker} variant="callout" />
			</View>
			<RemixLine center kit={kit} />
		</View>
	);
}

/**
 * The page's top, in four groups that each look like what they are: the stacked
 * cover; the name and what it's for; who made it; its needs and size as chips;
 * then Add and Share. One that was taken down has nothing to add.
 */
export function KitTop() {
	const { kit, takenDown } = useReadyKit();
	return (
		<View className="items-center gap-5 px-6">
			<KitPile coverKey={kit.coverKey} size={PILE} />
			<View className="items-center gap-2">
				<AppText center variant="title">
					{kit.name}
				</AppText>
				<AppText center className="max-w-80" color="muted" variant="subhead">
					{forLine(kit.forWhen)}
				</AppText>
			</View>
			<Byline />
			<KitFacts />
			{takenDown ? null : (
				<View className="mt-1 flex-row flex-wrap items-center justify-center gap-2.5">
					<AddControl />
					<ShareControl />
				</View>
			)}
		</View>
	);
}
