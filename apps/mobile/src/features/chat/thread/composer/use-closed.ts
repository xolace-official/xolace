import { useEffect, useState } from "react";
import { KeyboardController } from "react-native-keyboard-controller";
import type { Closed } from "../../chat-model";
import { useInFront } from "../../use-in-front";

/**
 * What stands in the composer's place, when they can't send. With the keyboard up it waits for that
 * to go down: taken away under it, the field leaves the messages where they were until the end, and
 * then they jump. Never the keyboard of what is open over the chat, such as a report.
 */
export function useClosed(closed: Closed | undefined): Closed | undefined {
	const isClosed = closed !== undefined;
	const inFront = useInFront();
	const [isDown, setIsDown] = useState(isClosed);
	if (!isClosed && isDown) {
		setIsDown(false);
	}
	// biome-ignore lint/plugin/no-unreasoned-effect: closing comes from the server, and only the keyboard says when it is down
	useEffect(() => {
		if (!isClosed) {
			return;
		}
		// If they can send again by then, it is false again at once.
		const swap = () => setIsDown(true);
		if (inFront && KeyboardController.isVisible()) {
			KeyboardController.dismiss().then(swap, swap);
		} else {
			swap();
		}
	}, [inFront, isClosed]);
	return isDown ? closed : undefined;
}
