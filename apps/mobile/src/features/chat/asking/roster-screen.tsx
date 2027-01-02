import { LegendList } from "@legendapp/list/react-native";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterChip } from "@/components/shared/filter-chip";
import { Loading } from "@/components/shared/loading";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { offIn } from "../chat-model";
import { COPY } from "../copy";
import { OffPage } from "../off-page";
import { ASKING } from "./copy";
import { RefusalNote } from "./refusal-note";
import { type RosterScreenData, useRosterScreen } from "./roster-data";
import type { RosterCard } from "./roster-model";
import { SheetHeader } from "./sheet-header";
import { XolacerCard } from "./xolacer-card";

const TEXT = ASKING.roster;
const CARD_ESTIMATE = 150;
const NONE: RosterCard[] = [];
const keyOf = ({ id }: RosterCard) => id;

/** Everyone they could ask for a chat: a sheet over Connect, or over what offered one. */
export function RosterScreen() {
	const { actions, state } = useRosterScreen();
	// The title says when Xolace can't be reached, in place of the app's banner.
	useClaimOfflineMessage();
	const ready = state.phase === "ready" ? state : undefined;
	const off = offIn(state);
	return (
		<>
			<SheetHeader
				onDone={actions.close}
				onHelp={actions.openHelp}
				size={off ? "small" : "large"}
				title={titleOf(state)}
			/>
			{off ? (
				<OffPage
					off={off}
					onEmail={actions.emailSupport}
					onHelp={actions.openHelp}
				/>
			) : (
				<LegendList
					className="flex-1 bg-background"
					contentContainerClassName="px-gutter pb-safe-offset-8"
					contentInsetAdjustmentBehavior="automatic"
					data={ready?.cards ?? NONE}
					estimatedItemSize={CARD_ESTIMATE}
					keyExtractor={keyOf}
					ListEmptyComponent={ready ? <Nobody /> : <Waiting />}
					ListHeaderComponent={ready ? <Top {...ready} /> : null}
					renderItem={({ item }) => (
						<XolacerCard card={item} onOpen={actions.open} />
					)}
				/>
			)}
		</>
	);
}

function titleOf(state: RosterScreenData["state"]): string {
	if (offIn(state)) {
		return "";
	}
	return state.phase === "ready" && state.connecting
		? COPY.connecting
		: ASKING.find;
}

function Top({
	chips,
	refusal,
}: Extract<RosterScreenData["state"], { phase: "ready" }>) {
	const { actions } = useRosterScreen();
	return (
		<View className="gap-4 pb-4">
			<AppText color="muted" variant="callout">
				{TEXT.intro}
			</AppText>
			{refusal ? (
				<View
					className="rounded-card border border-separator bg-surface p-4"
					testID="roster-refusal"
				>
					<RefusalNote onWay={actions.take} refusal={refusal} />
				</View>
			) : null}
			{chips.length > 0 ? (
				<ScrollView
					className="-mx-gutter"
					contentContainerClassName="gap-2 px-gutter"
					horizontal
					showsHorizontalScrollIndicator={false}
				>
					{chips.map(({ label, on, slug }) => (
						<FilterChip
							key={label}
							label={label}
							on={on}
							onPress={() => actions.choose(slug)}
						/>
					))}
				</ScrollView>
			) : null}
		</View>
	);
}

function Nobody() {
	const { actions, state } = useRosterScreen();
	const filtered =
		state.phase === "ready" &&
		state.chips.some(({ on, slug }) => on && slug !== null);
	const { body, title } = filtered ? TEXT.noMatch : TEXT.empty;
	return (
		<EmptyState
			action={
				filtered
					? {
							label: TEXT.noMatch.browse,
							onPress: () => actions.choose(null),
						}
					: undefined
			}
			art={filtered ? "lens" : "stools"}
			body={body}
			className="pt-10"
			title={title}
		/>
	);
}

const Waiting = () => (
	<Loading className="pt-16">
		<ActivityIndicator accessibilityLabel={TEXT.loading} className="pt-24" />
	</Loading>
);
