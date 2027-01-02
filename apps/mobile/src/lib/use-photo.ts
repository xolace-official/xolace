import { useState } from "react";
import { useConnected } from "@/lib/connection/use-connection";

/**
 * A photo to show, unless it wouldn't load, as when it was never seen before the phone went
 * offline. It gets another try once the connection comes back, however short the loss.
 */
export function usePhoto(url: string | undefined) {
	const connected = useConnected();
	const [failed, setFailed] = useState<{
		connected: boolean;
		url: string;
	} | null>(null);
	const gaveUp =
		failed !== null && failed.url === url && failed.connected === connected;
	return {
		onError: () => setFailed(url ? { connected, url } : null),
		// Else the next loss would bring the old failure back, and take away a photo that is there.
		onLoad: () => setFailed(null),
		shown: gaveUp ? undefined : url,
	};
}
