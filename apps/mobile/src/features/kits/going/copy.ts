/** Every string on how a kit of theirs is going (#1254): never who, or what didn't help. */
export const HOW_ITS_GOING = {
	about: (people: number) => `About ${people}`,
	added: (people: string) => `${people} people have added it`,
	asOf: "As of Monday",
	atLeast: (people: number) => `${people}+`,
	few: (from: number) => `Fewer than ${from} people have added it so far`,
	helped: (tenths: number) =>
		`About ${tenths} in 10 who tried it say it helped`,
	remixed: (people: string) =>
		`Remixed by ${people.charAt(0).toLowerCase()}${people.slice(1)}`,
	remixes: "Made from it, on the shelf",
	title: "How it's going",
} as const;
