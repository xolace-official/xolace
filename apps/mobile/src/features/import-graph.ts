import path from "node:path";
import ts from "typescript";

const FEATURE_FOLDER = /^features\/([^/]+)\//;

const APP_ROOT = path.resolve(import.meta.dirname, "../..");
export const SRC = path.join(APP_ROOT, "src");
// Metro's lookup order per platform: `foo.ios.tsx`, then `foo.native.tsx`, then
// `foo.tsx`. An import is an edge to whatever each platform would load.
const PLATFORM_SUFFIXES = [
	[".ios", ".native", ""],
	[".android", ".native", ""],
	[".web", ""],
];
const TEST_FILE = /\.(test|spec)\.tsx?$/;

export interface Import {
	devOnly: boolean;
	names: string[];
	specifier: string;
	targets: string[];
	typeOnly: boolean;
}

export type ImportGraph = Map<string, Import[]>;

function readConfig(): ts.ParsedCommandLine {
	const config = ts.getParsedCommandLineOfConfigFile(
		path.join(APP_ROOT, "tsconfig.json"),
		{},
		{ ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
	);
	if (!config) {
		throw new Error("Could not read apps/mobile/tsconfig.json");
	}
	return config;
}

function importBindings(node: ts.ImportDeclaration) {
	const clause = node.importClause;
	if (!clause) {
		return { names: [], typeOnly: false };
	}
	const named = clause.namedBindings;
	const elements = named && ts.isNamedImports(named) ? named.elements : [];
	const namespace = named !== undefined && ts.isNamespaceImport(named);
	const names = clause.isTypeOnly
		? []
		: [
				...elements
					.filter((e) => !e.isTypeOnly)
					.map((e) => (e.propertyName ?? e.name).text),
				...(namespace ? ["*"] : []),
			];
	const typeOnly =
		clause.isTypeOnly ||
		(!clause.name &&
			elements.length > 0 &&
			elements.every((e) => e.isTypeOnly));
	return { names, typeOnly };
}

const isDevFlag = (node: ts.Expression): boolean =>
	ts.isParenthesizedExpression(node)
		? isDevFlag(node.expression)
		: ts.isIdentifier(node) && node.text === "__DEV__";

/** A node that runs one branch only under `__DEV__`: `if (__DEV__) a else b`,
 * `__DEV__ ? a : b`, `__DEV__ && a`. Metro folds these the same way in release. */
function devBranch(
	node: ts.Node
): { condition: ts.Node; dev: ts.Node; other?: ts.Node } | undefined {
	if (ts.isIfStatement(node) && isDevFlag(node.expression)) {
		return {
			condition: node.expression,
			dev: node.thenStatement,
			other: node.elseStatement,
		};
	}
	if (ts.isConditionalExpression(node) && isDevFlag(node.condition)) {
		return {
			condition: node.condition,
			dev: node.whenTrue,
			other: node.whenFalse,
		};
	}
	if (
		ts.isBinaryExpression(node) &&
		node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
		isDevFlag(node.left)
	) {
		return { condition: node.left, dev: node.right };
	}
	return undefined;
}

export function buildGraph(): ImportGraph {
	const config = readConfig();
	const host = ts.createCompilerHost(config.options);
	const platformOptions = PLATFORM_SUFFIXES.map((moduleSuffixes) => ({
		...config.options,
		moduleSuffixes,
	}));
	const files = config.fileNames.filter(
		(f) => f.startsWith(`${SRC}/`) && !f.endsWith(".d.ts") && !TEST_FILE.test(f)
	);
	const graph: ImportGraph = new Map();
	for (const file of files) {
		const source = ts.createSourceFile(
			file,
			ts.sys.readFile(file) ?? "",
			ts.ScriptTarget.Latest
		);
		const imports: Import[] = [];
		const add = (
			specifier: string,
			typeOnly: boolean,
			names: string[] = [],
			devOnly = false
		) => {
			const targets = new Set<string>();
			for (const options of platformOptions) {
				const resolved = ts.resolveModuleName(
					specifier,
					file,
					options,
					host
				).resolvedModule;
				if (resolved && !resolved.isExternalLibraryImport) {
					targets.add(resolved.resolvedFileName);
				}
			}
			imports.push({
				devOnly,
				names,
				specifier,
				targets: [...targets],
				typeOnly,
			});
		};
		const visit = (node: ts.Node, dev: boolean) => {
			const guarded = devBranch(node);
			if (guarded) {
				visit(guarded.condition, dev);
				visit(guarded.dev, true);
				if (guarded.other) {
					visit(guarded.other, dev);
				}
				return;
			}
			if (
				ts.isImportDeclaration(node) &&
				ts.isStringLiteral(node.moduleSpecifier)
			) {
				const { names, typeOnly } = importBindings(node);
				add(node.moduleSpecifier.text, typeOnly, names);
			} else if (
				ts.isExportDeclaration(node) &&
				node.moduleSpecifier &&
				ts.isStringLiteral(node.moduleSpecifier)
			) {
				add(node.moduleSpecifier.text, node.isTypeOnly);
			} else if (
				ts.isCallExpression(node) &&
				node.arguments.length === 1 &&
				ts.isStringLiteral(node.arguments[0]) &&
				(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
					(ts.isIdentifier(node.expression) &&
						node.expression.text === "require"))
			) {
				add(node.arguments[0].text, false, [], dev);
			}
			ts.forEachChild(node, (child) => visit(child, dev));
		};
		visit(source, false);
		graph.set(file, imports);
	}
	return graph;
}

export function findCycles(nodes: string[], next: (n: string) => string[]) {
	let counter = 0;
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const stack: string[] = [];
	const onStack = new Set<string>();
	const cycles: string[][] = [];
	const connect = (v: string) => {
		index.set(v, counter);
		low.set(v, counter);
		counter += 1;
		stack.push(v);
		onStack.add(v);
		for (const w of next(v)) {
			if (!index.has(w)) {
				connect(w);
				low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0));
			} else if (onStack.has(w)) {
				low.set(v, Math.min(low.get(v) ?? 0, index.get(w) ?? 0));
			}
		}
		if (low.get(v) === index.get(v)) {
			const component: string[] = [];
			let w: string | undefined;
			do {
				w = stack.pop();
				if (w !== undefined) {
					onStack.delete(w);
					component.push(w);
				}
			} while (w !== undefined && w !== v);
			if (component.length > 1) {
				cycles.push(component.sort());
			}
		}
	};
	for (const n of nodes) {
		if (!index.has(n)) {
			connect(n);
		}
	}
	return cycles;
}

export const relative = (file: string) => path.relative(SRC, file);

export const featureOf = (file: string) =>
	relative(file).match(FEATURE_FOLDER)?.[1];
