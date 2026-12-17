/**
 * Android back inside a layer with a window of its own (the app lock's Modal). Back there
 * reaches only the Modal's `onRequestClose`, never `BackHandler`, so a HeroUI menu open in
 * the layer can't take it itself. What opens in the layer adds its close here; the layer
 * asks `takeBack` first and handles back itself only when nothing was open.
 */
export function createLayerBack() {
	const closers: (() => void)[] = [];
	return {
		/** Closes on back while added; returns the remover. */
		add(close: () => void) {
			closers.push(close);
			return () => {
				const at = closers.lastIndexOf(close);
				if (at !== -1) {
					closers.splice(at, 1);
				}
			};
		},
		/**
		 * Closes what opened last, and drops it at once: a second back before the close has
		 * rendered (or a menu that drew nothing) goes on down, never swallowed. False when
		 * nothing in the layer is open.
		 */
		takeBack() {
			const close = closers.pop();
			close?.();
			return close !== undefined;
		},
	};
}

export type LayerBack = ReturnType<typeof createLayerBack>;
