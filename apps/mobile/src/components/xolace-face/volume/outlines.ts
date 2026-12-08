// Flux's bodies as outlines for the volume engine (0..100 box, geometry inside 8..92). Each
// clockwise subpath turns as its own part, a mirror-symmetric one turns round; see the engine's
// notes in docs/plan/flux-volume.md before editing one.
import { circle, fitAbout, rrect, stalk } from "./outline-shapes";

/** The kit's paths run 2..97; the engine wants 8..92. */
export const FIT = 0.86;

/** The brand flame. */
export const FLAME = fitAbout(
	"M50 97 C25 97 9 82 9 61 C9 43 19 31 31 22 C39 16 47 10 51 2 C55 10 55 18 60 23 C64 20 70 16 77 12 C78 19 79 25 82 31 C88 40 91 50 91 61 C91 82 75 97 50 97 Z",
	FIT
);

export const CLOUD = fitAbout(
	"M24 88 C10 88 5 74 12 66 C5 55 14 42 27 45 C29 31 45 25 55 34 C63 23 82 28 81 43 C94 45 97 60 88 67 C95 78 87 90 75 88 Z",
	FIT
);

/** A pot (the face) with a stem, a bud and two leaves. From open-bot-avatar's examples (MIT). */
export const SPROUT = [
	"M49.5 19H50.5A3 3 0 0 1 53.5 22V46H46.5V22A3 3 0 0 1 49.5 19Z",
	"M49 38C36 41 22.5 36 17.6 23.4A1.4 1.4 0 0 1 18.4 21.6C29 17.5 41.5 21.5 49 34Z",
	"M51 30C57 14.5 72 8.5 82.6 11.8A1.4 1.4 0 0 1 83.5 13.4C80.5 27.5 66 35.5 51 34Z",
	"M24 44H76A4 4 0 0 1 80 48V54A4 4 0 0 1 76 58H24A4 4 0 0 1 20 54V48A4 4 0 0 1 24 44Z",
	"M24 56H76L71 84C70.4 87.5 68 90 64.5 90H35.5C32 90 29.6 87.5 29 84Z",
].join("");

/** A cup of tea: the bowl (the face) under a rim, a saucer, a loop handle and a curl of steam. */
export const TEACUP = [
	"M44 33C38 29 38 23 43 19C48 16 48 12 45 8C53 10 56 17 50 22C46 25 47 29 50 32Z",
	rrect(15, 34, 64, 7, 3.5),
	"M20 38L74 38C77 38 78 40 78 43C77 64 67 77 47 77C27 77 17 64 16 43C16 40 17 38 20 38Z",
	circle(80, 53, 9),
	circle(82, 53, 4.5, true),
	"M14 75L80 75C83 75 84 77 82 79C79 83 74 86 68 86L26 86C20 86 15 83 12 79C10 77 11 75 14 75Z",
].join("");

/**
 * A light you carry: a loop, a chimney, a wide roof over the glass (the face), a flared base.
 * The symmetric parts turn round, so the roof and base come out as cones.
 */
export const LANTERN = [
	circle(50, 14, 5.5),
	circle(50, 14, 2.5, true),
	rrect(44, 18, 12, 6, 2),
	"M44 22L56 22C58 22 60 23 62 24L80 32C84 34 83 37 79 37L21 37C17 37 16 34 20 32L38 24C40 23 42 22 44 22Z",
	rrect(30, 35, 40, 39, 8),
	"M31 72L69 72C72 72 73 74 74 76L76 82C77 85 75 86 72 86L28 86C25 86 23 85 24 82L26 76C27 74 28 72 31 72Z",
].join("");

/** The night companion: an egg of a body, tufts, wings off its sides and three-toed feet. */
export const OWL = [
	"M31 34C29 29 26 24 23 21C22 20 23 19 24.5 19.5C27 20.5 29 22 31 23.5C30.5 21 30 19 30 17C30 15.5 31.5 15 32.5 16C36 19.5 40 23 43 26Z",
	"M57 26C60 23 64 19.5 67.5 16C68.5 15 70 15.5 70 17C70 19 69.5 21 69 23.5C71 22 73 20.5 75.5 19.5C77 19 78 20 77 21C74 24 71 29 69 34Z",
	"M50 21C63 21 74 32 77 46C80 60 78 75 67 82C62 85 56 86 50 86C44 86 38 85 33 82C22 75 20 60 23 46C26 32 37 21 50 21Z",
	"M28 72C26 76 24 80 22 83C17 80 14 73 14 65C14 56 19 49 27 45Z",
	"M73 45C81 49 86 56 86 65C86 73 83 80 78 83C76 80 74 76 72 72Z",
	"M35 83C35 81 47 81 47 83C47 85 46 89 44.5 89C43.5 89 43 88 43 87C43 89 42 90 41 90C40 90 39 89 39 87C39 88 38.5 89 37.5 89C36 89 35 86 35 83Z",
	"M53 83C53 81 65 81 65 83C65 85 64 89 62.5 89C61.5 89 61 88 61 87C61 89 60 90 59 90C58 90 57 89 57 87C57 88 56.5 89 55.5 89C54 89 53 86 53 83Z",
].join("");

/** At your own pace: a round shell (the face) on a foot, a head and two feelers. */
export const SNAIL = [
	stalk(16, 47, 14, 29, 6),
	circle(14, 26, 5),
	stalk(25, 47, 27, 27, 6),
	circle(27, 24, 5),
	"M20 42C26 42 30 46 30 53L30 72L84 72C89 72 92 76 92 79C92 83 89 86 84 86L20 86C14 86 10 82 10 76L10 53C10 46 14 42 20 42Z",
	circle(60, 46, 29),
].join("");
