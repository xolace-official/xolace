/**
 * The still picture before any JavaScript runs: the dots the launch cover then sets
 * drifting. The sizes and colours are the cover's (`src/lib/loose-dots/`, `bg-launch-*`
 * in `src/global.css`); `src/features/launch/native-splash.test.ts` keeps them equal.
 */
export const NATIVE_SPLASH = {
	android: { imageWidth: 190 },
	backgroundColor: "#F7F5FB",
	dark: {
		backgroundColor: "#0E0C15",
		image: "./assets/images/launch/dots-dark.png",
	},
	image: "./assets/images/launch/dots-light.png",
	imageWidth: 330,
};
