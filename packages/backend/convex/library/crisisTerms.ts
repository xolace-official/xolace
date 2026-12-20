const CRISIS_TERMS = [
	"suicide",
	"suicidal",
	"kms",
	"kill myself",
	"killing myself",
	"end my life",
	"ending my life",
	"end it all",
	"want to die",
	"wanna die",
	"self harm",
	"selfharm",
	"hurt myself",
	"hurting myself",
	"cut myself",
	"cutting myself",
	"overdose",
	"no reason to live",
	"better off dead",
];

export const isCrisisQuery = (text: string) => {
	const padded = ` ${text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim()} `;
	return CRISIS_TERMS.some((term) => padded.includes(` ${term} `));
};
