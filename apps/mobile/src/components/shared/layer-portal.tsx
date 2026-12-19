import { PortalHost } from "heroui-native";
import { createContext, type ReactNode, use, useEffect } from "react";
import type { LayerBack } from "@/components/shared/layer-back";

interface Layer {
	back: LayerBack;
	name: string;
}

const LayerPortalContext = createContext<Layer | null>(null);

/**
 * A layer drawn above the app's own window (the app lock's cover) with its own portal
 * host. HeroUI's root host sits beneath such a layer: on Android it's in the activity's
 * window, under the cover's Modal window. A menu opened inside the layer portals here
 * instead (`AppMenu`), drawn in place with no window of its own, so it shows on the layer,
 * and closes on back before the layer does (`layer-back.ts`).
 */
export function LayerPortal({
	name,
	back,
	children,
}: {
	name: string;
	back: LayerBack;
	children: ReactNode;
}) {
	return (
		<LayerPortalContext value={{ back, name }}>
			{children}
			<PortalHost name={name} />
		</LayerPortalContext>
	);
}

/** The host of the layer this is drawn in, or null in the app's own window. */
export const useLayerPortal = () => use(LayerPortalContext)?.name ?? null;

/** Inside a layer, back closes this first while it's open. Outside one, nothing. */
export function useCloseOnLayerBack(open: boolean, close: () => void) {
	const back = use(LayerPortalContext)?.back;
	// biome-ignore lint/plugin/no-unreasoned-effect: registers close with the back-handler stack while the layer is open.
	useEffect(() => {
		if (!(open && back)) {
			return;
		}
		return back.add(close);
	}, [open, close, back]);
}
