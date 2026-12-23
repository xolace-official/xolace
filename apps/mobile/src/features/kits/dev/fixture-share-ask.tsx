import { useState } from "react";
import { ShareAskProvider } from "../share/share-ask-data";
import { ShareAskScreen } from "../share/share-ask-screen";
import { nameReady, type ShareAsk } from "../share/share-model";

/** The sheet before a link goes out, on a fixed ask: sending does nothing. */
export function FixtureShareAsk({
	ask,
	fix = false,
}: {
	ask: ShareAsk;
	fix?: boolean;
}) {
	const [firstName, setFirstName] = useState("");
	return (
		<ShareAskProvider
			value={{
				actions: { send: () => undefined, setFirstName },
				state: {
					ask,
					busy: false,
					firstName,
					fix,
					ready: nameReady(ask, firstName),
				},
			}}
		>
			<ShareAskScreen />
		</ShareAskProvider>
	);
}
