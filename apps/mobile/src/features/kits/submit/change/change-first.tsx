import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../../items/item-button";
import { MAKE_KIT } from "../../make/copy";
import { KindIcon } from "../../make/item/kind-icon";
import { WordsSide } from "../../make/words-side";
import { KIT_SUBMIT } from "../copy";
import { canTake, type ToChange, toChange } from "../shelf-words";
import { useKitForShelf, useSubmitScreen } from "../submit-data";
import { ChangeForm } from "./change-form";

const COPY = KIT_SUBMIT.change;
const WORDS = MAKE_KIT.steps.words;

const titleOf = ({ item, key }: ToChange) =>
	item?.name ?? (key === "name" ? COPY.name : COPY.forWhen);

/** One part to change: Xolace's words to take, or their own to write. No keeping it. */
function ChangeCard({ index, part }: { index: number; part: ToChange }) {
	const { actions } = useSubmitScreen();
	const [writing, setWriting] = useState(false);
	const flags = part.item?.suggestion.flags ?? [];
	return (
		<View
			className="gap-3 rounded-card border border-border bg-surface p-4"
			testID={`kit-submit-change-${index}`}
		>
			<View className="flex-row items-center gap-3">
				{part.item ? <KindIcon item={part.item} /> : null}
				<AppText className="flex-1" variant="headline">
					{titleOf(part)}
				</AppText>
			</View>
			{(flags.length > 0
				? flags.map((flag) => WORDS.why[flag])
				: [COPY.why]
			).map((why) => (
				<AppText color="muted" key={why} variant="callout">
					{why}
				</AppText>
			))}
			{writing ? (
				<ChangeForm onClose={() => setWriting(false)} part={part} />
			) : (
				<>
					<WordsSide label={WORDS.yours} lines={part.mine} />
					{part.xolaces.length > 0 ? (
						<WordsSide label={WORDS.suggests} lines={part.xolaces} theirs />
					) : null}
					{canTake(part) ? (
						<ItemButton
							label={WORDS.takeXolaces}
							onPress={() => actions.takeXolaces(part.key)}
							testID={`kit-submit-use-xolaces-${index}`}
						/>
					) : null}
					<ItemButton
						label={COPY.edit}
						onPress={() => setWriting(true)}
						quiet
						testID={`kit-submit-edit-${index}`}
					/>
				</>
			)}
		</View>
	);
}

/** What still mentions something only they know, each to change before it can go. */
export function ChangeFirst() {
	const { shelf, unread } = useKitForShelf();
	const parts = toChange(shelf);
	if (parts.length === 0) {
		return unread ? (
			<AppText className="px-1" color="muted" variant="footnote">
				{KIT_SUBMIT.unread}
			</AppText>
		) : null;
	}
	return (
		<View className="gap-3">
			<View className="gap-1 px-1">
				<AppText accessibilityRole="header" variant="headline">
					{COPY.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{COPY.line}
				</AppText>
			</View>
			{parts.map((part, i) => (
				<ChangeCard index={i} key={part.key} part={part} />
			))}
		</View>
	);
}
