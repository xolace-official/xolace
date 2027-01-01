import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { BEATS, STORY } from "./copy";
import { CoalCanvas } from "./dots/coal-canvas";
import { FireCanvas } from "./dots/fire-canvas";
import { useFormations } from "./dots/use-formations";
import { useFirstRunContext } from "./first-run-data";
import { SeatSheet } from "./seat/seat-sheet";
import { useStage } from "./stage";
import { StageFrame } from "./stage-frame";
import { StoryBars } from "./story/story-bars";
import { StoryControls } from "./story/story-controls";
import { closeSeat, LANDING, NB, openSeat } from "./story/story-scene";
import { StoryWords } from "./story/story-words";
import { useStoryEngine } from "./story/use-story-engine";
import { useStoryGesture } from "./story/use-story-gesture";

/**
 * The first run, from the launch's dots to your place by the fire: the landing, four cards
 * and the sign-in seat. It's one scene in one canvas (`FireCanvas`), moved by one engine
 * (`story-scene.ts`); the words and buttons are ordinary views over it.
 */
export function FirstRunScreen() {
	const { state } = useFirstRunContext();
	const stage = useStage();
	const forms = useFormations();
	const { act, beat, eng, open, seated, signIn, signing, step } =
		useStoryEngine();
	const gesture = useStoryGesture(eng, stage.dx, stage.dy);
	const onCard = beat !== LANDING && !open;
	return (
		<View className="flex-1 bg-first-run-ground">
			{state.ready ? <StatusBar hidden={false} style="light" /> : null}
			<StageFrame stage={stage}>
				<FireCanvas eng={eng} forms={forms} stage={stage} />
				<GestureDetector gesture={gesture}>
					<View accessible={false} className="absolute inset-0">
						{onCard ? (
							<View
								accessibilityActions={[
									{ name: "increment" },
									{ name: "decrement" },
								]}
								accessibilityLabel={STORY.position(
									beat + 1,
									NB,
									BEATS[beat].label
								)}
								accessibilityLiveRegion="polite"
								accessibilityRole="adjustable"
								accessible
								className="absolute inset-x-5 h-11"
								onAccessibilityAction={(a) =>
									step(a.nativeEvent.actionName === "increment" ? 1 : -1)
								}
								style={{ top: stage.dy + 64 }}
							/>
						) : null}
						<StoryWords beat={beat} eng={eng} hidden={open} stage={stage} />
					</View>
				</GestureDetector>
				<StoryBars eng={eng} stage={stage} />
				<SeatSheet
					eng={eng}
					onBack={() =>
						act((e) => {
							"worklet";
							closeSeat(e);
						})
					}
					onSignIn={signIn}
					open={open}
					seated={seated}
					signing={signing}
					stage={stage}
				/>
				{open ? <CoalCanvas eng={eng} stage={stage} /> : null}
				<StoryControls
					beat={beat}
					eng={eng}
					hidden={open}
					onNext={() => step(1)}
					onSeat={() =>
						act((e) => {
							"worklet";
							openSeat(e);
						})
					}
					stage={stage}
				/>
			</StageFrame>
		</View>
	);
}
