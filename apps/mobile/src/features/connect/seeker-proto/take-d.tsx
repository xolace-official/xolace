// PROTOTYPE (throwaway, #1290). Take D, the mix the user asked for after trying A, B and C:
// - C's roster sheet over Connect, opened from the floating button;
// - a card opens A's full Xolacer page, pushed inside that same sheet ("‹ Xolacers" back);
// - "Ask to talk" there, the first time, turns the sheet into C's three swipe pages, the
//   last of which sends; once seen, Ask sends straight away;
// - sent, the sheet closes and the request waits in C's strip over Connect. Reopening the
//   person's page shows the request's state in the button's place, as in A.
import { Modal, View } from "react-native";
import Animated, { SlideInRight, SlideOutRight } from "react-native-reanimated";
import { ConnectMini } from "./parts/connect-mini";
import { Profile } from "./take-a";
import { PrimerPages, RosterSheet, sendAndClose } from "./take-c";
import { actions, useSeeker } from "./use-seeker-proto";

export function TakeD() {
	const s = useSeeker();
	return (
		<>
			<ConnectMini take="d" />
			<Modal
				animationType="slide"
				onRequestClose={() => actions.go("connect")}
				presentationStyle="pageSheet"
				visible={s.screen !== "connect"}
			>
				<SheetBody />
			</Modal>
		</>
	);
}

/**
 * A push inside the sheet: the roster stays mounted underneath, the page slides over it
 * and back off, and the primer slides over the page. Nothing unmounts mid-slide, so the
 * sheet's own (white) backing never shows through.
 */
function SheetBody() {
	const s = useSeeker();
	return (
		<View className="flex-1 bg-background">
			<RosterSheet onOpen={(id) => actions.go("profile", id)} />
			{s.screen === "profile" ? (
				<Animated.View
					className="absolute inset-0 bg-background"
					entering={SlideInRight.duration(280)}
					exiting={SlideOutRight.duration(240)}
				>
					<Profile
						onAsk={() => (s.primerSeen ? sendAndClose() : actions.ask())}
						sheet
						take="d"
					/>
				</Animated.View>
			) : null}
			{s.primer ? (
				<Animated.View
					className="absolute inset-0 bg-background"
					entering={SlideInRight.duration(280)}
					exiting={SlideOutRight.duration(240)}
				>
					<PrimerPages />
				</Animated.View>
			) : null}
		</View>
	);
}
