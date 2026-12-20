import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { KIT_PAGE, REACH_OUT } from "../copy";
import { useReachOutScreen } from "./reach-out-data";

function Row({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			className="rounded-row bg-surface-secondary px-4 py-3.5"
			onPress={onPress}
			testID={testID}
		>
			<AppText variant="body">{label}</AppText>
		</PressScale>
	);
}

/**
 * The sheet that fills a reach out slot: one of their people, or a phone
 * contact. With memory off, only contacts.
 */
export function ReachOutScreen() {
	const { actions, state } = useReachOutScreen();
	if (state.phase === "loading") {
		return (
			<View className="items-center px-gutter py-10">
				<Loading>
					<ActivityIndicator />
				</Loading>
			</View>
		);
	}
	if (state.phase === "closed") {
		return (
			<AppText center className="px-gutter py-10" variant="body">
				{KIT_PAGE.closed}
			</AppText>
		);
	}
	return (
		<View className="gap-5 px-gutter pt-8 pb-6">
			<AppText accessibilityRole="header" center variant="headline">
				{REACH_OUT.title(state.slot)}
			</AppText>
			{state.people.length > 0 ? (
				<View className="gap-2">
					<AppText color="muted" variant="footnote">
						{REACH_OUT.people}
					</AppText>
					{state.people.map((person, i) => (
						<Row
							key={person.id}
							label={person.name}
							onPress={() => actions.pickPerson(person.id)}
							testID={`reach-out-person-${i}`}
						/>
					))}
				</View>
			) : null}
			<View className="gap-2">
				<Row
					label={REACH_OUT.contact}
					onPress={actions.pickContact}
					testID="reach-out-contact"
				/>
				<AppText color="muted" variant="footnote">
					{REACH_OUT.contactLine}
				</AppText>
				{state.personalMemory ? null : (
					<AppText color="muted" variant="footnote">
						{REACH_OUT.peopleOff}
					</AppText>
				)}
			</View>
		</View>
	);
}
