import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { MAKE_KIT } from "../copy";
import { AddButton } from "../item/add-button";
import type { MakeItem, MakeKit } from "../make-model";
import { PickRow } from "./pick-row";

const COPY = MAKE_KIT.steps.pick;

function Part({
	from,
	items,
	title,
}: {
	from: MakeItem["from"];
	items: MakeItem[];
	title: string;
}) {
	const listed = items.some((item) => item.from === from);
	return listed ? (
		<View className="gap-1">
			<AppText color="muted" variant="footnote">
				{title}
			</AppText>
			<View className="-mx-3">
				{items.map((item, i) =>
					item.from === from ? (
						<PickRow index={i} item={item} key={item.key} />
					) : null
				)}
			</View>
		</View>
	) : null;
}

/** What's in it: their own things, what they added from Xolace, and more to add. */
export function PickStep({ kit }: { kit: MakeKit }) {
	return (
		<>
			<View className="gap-1">
				<AppText accessibilityRole="header" variant="title">
					{COPY.title}
				</AppText>
				<AppText color="muted" variant="callout">
					{COPY.line}
				</AppText>
			</View>
			<Part from="yours" items={kit.items} title={COPY.yours} />
			<Part from="xolace" items={kit.items} title={COPY.fromXolace} />
			<AddButton />
		</>
	);
}
