/** The Sections sheet (#1001): drafting is free, ✓ keeps the plan, ✕ leaves it. */
export const SECTIONS_SHEET_COPY = {
	addPart: "Add a section",
	/** Adding a style to the whole piece or to one part (#1040). */
	addStyle: "Add a style",
	addStyleTo: (name: string | null) =>
		name === null ? "Add a style to the whole piece" : `Add a style to ${name}`,
	clear: "Clear sections",
	close: "Close",
	draft: "Draft the sections · free",
	draftAgain: "Draft again · free",
	drafting: "Drafting the sections…",
	empty:
		"Xolace drafts the parts of your piece from your description. Change any of it. Drafting is free.",
	heavier: (name: string) => `Make ${name} longer`,
	instrumental:
		"Instrumental, so the parts carry no words. Turn on Lyrics to write lines for each one.",
	keep: "Use these sections",
	lighter: (name: string) => `Make ${name} shorter`,
	linesLabel: (name: string) => `Lines for ${name}`,
	linesPlaceholder: "Lines for this part, or none",
	lineTooLong: (name: string) =>
		`A line in ${name} is too long to sing. Split it in two.`,
	/** The draft buttons' menu, with lines written (the maker's or a draft's). */
	lyricsChoices: { keep: "Keep the lyrics", new: "Write new lyrics" },
	/** Android: the draft button opens that menu. */
	lyricsMenuHint: "Keep the lyrics or write new ones",
	nameLabel: "Section name",
	needWords: "Say what you want to hear first.",
	privacy:
		"Your sections and lyrics go to Xolace's music partner to make this piece.",
	quoted: (description: string) => `“${description}”`,
	removePart: (name: string) => `Remove ${name}`,
	removeStyle: (style: string) => `Remove ${style}`,
	styleDuplicate: "That style is already here.",
	/** ElevenLabs takes styles in English only; lyrics can be in any language. */
	styleEnglish:
		"Styles are in English, even when your lyrics aren't. Use plain letters, numbers and punctuation.",
	/**
	 * Behind the info icon (#1040), in a sheet of its own: what a style is,
	 * as the draft writes them and as ElevenLabs' composition plans read
	 * them. The whole piece's styles go on every part, a part's own on top.
	 */
	styleHint: {
		done: "Got it",
		examples: "For example",
		/** The info icon. */
		label: "What's a style?",
		part: {
			body: "A style is a short phrase for how the music sounds. The ones here shape just this part, on top of the whole piece's: its instruments, its energy, how it moves.",
			examples: [
				"soft strings",
				"builds up",
				"gentle percussion with brushed snare",
			],
			/** One more, when the piece is sung. */
			sung: "whispered vocals",
			title: (name: string) => `Styles for ${name}`,
		},
		tips: [
			{
				lead: "Be specific",
				rest: "“Warm acoustic guitar with light fingerpicking” says more than “guitar”.",
			},
			{
				lead: "Write them in English",
				rest: "Your lyrics can be in any language.",
			},
			{
				lead: "Describe the sound, not an artist",
				rest: "Our music partner can't use the names of artists, songs or labels.",
			},
		],
		whole: {
			body: "A style is a short phrase for how your piece sounds: its genre, mood, tempo, main instruments. The ones here carry through every part.",
			examples: ["lo-fi", "warm and unhurried", "80 BPM", "soft piano"],
			sung: "close, quiet vocals",
			title: "What's a style?",
		},
	},
	styleLabel: (name: string | null) =>
		name === null ? "A style for the whole piece" : `A style for ${name}`,
	stylePlaceholder: "A style",
	styleTooLong: (max: number) => `A style can be up to ${max} characters.`,
	subtitle: (length: string, sung: boolean) =>
		`${length} · ${sung ? "with lyrics" : "instrumental"}`,
	tooManyLines: (name: string) =>
		`${name} has more lines than a part can sing. Move some to another part.`,
	tooMuch: "That's more lyrics than a piece can sing. Shorten some parts.",
	unnamed: "Section",
	whole: "The whole piece",
} as const;
