import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { MAKE_KIT } from "../copy";
import { KindIcon } from "../item/kind-icon";
import { useMakeKitScreen } from "../make-data";
import {
	type FlaggedItem,
	type MakeKit,
	toLookAt,
	wordsLine,
} from "../make-model";
import { changedWords, hasXolaces } from "../wording";

const COPY = MAKE_KIT.steps.words;

function Side({
	label,
	lines,
	theirs,
}: {
	label: string;
	lines: string[];
	theirs?: boolean;
}) {
	return (
		<View
			className={cn(
				"gap-1 rounded-row p-3",
				theirs ? "bg-accent-wash" : "bg-surface-secondary"
			)}
		>
			<AppText color={theirs ? "accentInk" : "muted"} variant="caption">
				{label}
			</AppText>
			{lines.map((line) => (
				<AppText key={line} variant="callout">
					{line}
				</AppText>
			))}
		</View>
	);
}

/** One item's words beside Xolace's, to take or leave; with none of its own, to edit. */
function Suggestion({ item, left }: { item: FlaggedItem; left: number }) {
	const { actions } = useMakeKitScreen();
	const { suggestion } = item;
	const { mine, xolaces } = changedWords(item);
	const toTake = hasXolaces(suggestion);
	return (
		<View
			className="gap-3 rounded-card border border-border bg-surface p-4"
			testID="make-kit-suggestion"
		>
			<View className="flex-row items-center gap-3">
				<KindIcon item={item} />
				<AppText className="flex-1" variant="headline">
					{item.name}
				</AppText>
				<AppText color="subtle" variant="caption">
					{left === 1 ? COPY.last : COPY.left(left)}
				</AppText>
			</View>
			{suggestion.flags.map((flag) => (
				<AppText color="muted" key={flag} variant="callout">
					{COPY.why[flag]}
				</AppText>
			))}
			<Side label={COPY.yours} lines={mine} />
			{toTake ? <Side label={COPY.suggests} lines={xolaces} theirs /> : null}
			{suggestion.action ? (
				<AppText color="accentInk" variant="footnote">
					{COPY.reachOut}
				</AppText>
			) : null}
			<View className="flex-row items-center gap-5">
				<GlassButton
					accessibilityRole="button"
					className="h-11 items-center justify-center px-5"
					fill="accent"
					onPress={() =>
						toTake ? actions.takeXolaces(item.key) : actions.editItem(item.key)
					}
					testID={toTake ? "make-kit-use-xolaces" : "make-kit-edit-words"}
				>
					<AppText color="accentForeground" variant="callout" weight="semibold">
						{toTake ? COPY.takeXolaces : COPY.edit}
					</AppText>
				</GlassButton>
				<PressScale
					accessibilityRole="button"
					className="py-2"
					onPress={() => actions.keepMine(item.key)}
					testID="make-kit-keep-mine"
				>
					<AppText color="muted" variant="callout" weight="semibold">
						{COPY.keepMine}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}

/** The words: what to look at, one item at a time. */
export function WordsStep({ kit }: { kit: MakeKit }) {
	const flagged = toLookAt(kit);
	const [current] = flagged;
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
			{current ? (
				<Suggestion item={current} key={current.key} left={flagged.length} />
			) : (
				<AppText color="muted" variant="callout">
					{wordsLine(kit)}
				</AppText>
			)}
		</>
	);
}
