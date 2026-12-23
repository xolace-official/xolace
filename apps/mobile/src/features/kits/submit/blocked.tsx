import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KIT_PAGE } from "../copy";
import { ItemButton } from "../items/item-button";
import { KIT_SUBMIT } from "./copy";
import { type SubmitState, useSubmitScreen } from "./submit-data";

type Stopped = Exclude<SubmitState, { phase: "loading" | "ready" }>;

/** The way on, where there is one: their date of birth, or changing the kit. */
function WayOn({ state }: { state: Stopped }) {
	const { actions } = useSubmitScreen();
	if (state.phase === "failed") {
		return (
			<ItemButton
				label={KIT_SUBMIT.load.retry}
				onPress={actions.retry}
				testID="kit-submit-retry"
			/>
		);
	}
	if (state.phase !== "blocked") {
		return null;
	}
	const copy = KIT_SUBMIT.blocked[state.why];
	return "button" in copy ? (
		<>
			<ItemButton
				label={copy.button}
				onPress={
					state.why === "age_required" ? actions.addBirthDate : actions.editKit
				}
				testID="kit-submit-way-on"
			/>
			{state.creditHelps ? (
				<ItemButton
					label={KIT_SUBMIT.blockedCredit.button}
					onPress={actions.changeCredit}
					quiet
					testID="kit-submit-credit"
				/>
			) : null}
		</>
	) : null;
}

/** Why the kit can't go up now. */
export function Blocked({ state }: { state: Stopped }) {
	const said: { body: string | null; title: string } =
		state.phase === "blocked"
			? {
					...KIT_SUBMIT.blocked[state.why],
					...(state.creditHelps ? { body: KIT_SUBMIT.blockedCredit.body } : {}),
				}
			: {
					body: null,
					title:
						state.phase === "failed" ? KIT_SUBMIT.load.failed : KIT_PAGE.closed,
				};
	return (
		<View
			className="flex-1 items-center justify-center gap-3 px-10"
			testID="kit-submit-blocked"
		>
			<AppText accessibilityRole="header" center variant="headline">
				{said.title}
			</AppText>
			{said.body ? (
				<AppText center color="muted" variant="callout">
					{said.body}
				</AppText>
			) : null}
			<WayOn state={state} />
		</View>
	);
}
