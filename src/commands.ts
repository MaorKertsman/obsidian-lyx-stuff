import { Editor } from 'obsidian';
import { insertWithTabStops, isInsideMath } from './tabstops';

export type CommandHandler = (editor: Editor, args: string) => void;

// Commands that take 1 argument: \cmd{}
const ONE_ARG = new Set([
	// Accents & decorations
	'\\hat', '\\vec', '\\bar', '\\dot', '\\ddot', '\\tilde',
	'\\check', '\\breve', '\\grave', '\\acute',
	'\\widehat', '\\widetilde',
	'\\overline', '\\underline',
	'\\overleftarrow', '\\overrightarrow', '\\underrightarrow',
	'\\overbrace', '\\underbrace',
	'\\cancel',
	'\\boxed',
	// Roots
	'\\sqrt',
	'\\root',
	// Font commands
	'\\text', '\\boldsymbol',
	'\\mathcal', '\\mathbb', '\\mathscr', '\\mathfrak', '\\mathrm',
	'\\mathbf', '\\mathit', '\\mathsf', '\\mathtt',
	// Tags & labels
	'\\tag',
	// Operators with one arg
	'\\operatorname',
]);

// Commands that take 2 arguments: \cmd{}{}
const TWO_ARG = new Set([
	'\\frac', '\\nicefrac',
	'\\overset', '\\underset',
	'\\stackrel',
	'\\xrightarrow',
	'\\cancelto',
	'\\stackrelthree',
]);

// Commands that get subscript and superscript: \cmd_{}^{}
const SUB_SUP = new Set([
	'\\sum', '\\prod', '\\coprod',
	'\\intop', '\\int',
	'\\bigcup', '\\bigcap',
	'\\bigotimes', '\\bigoplus',
	'\\bigvee', '\\bigwedge',
]);

// Commands that get only subscript: \cmd_{}
const SUB_ONLY = new Set([
	'\\lim', '\\liminf', '\\limsup',
	'\\ointop', '\\oiintop', '\\iintop', '\\iiintop', '\\varoiintop',
	'\\min', '\\max', '\\inf', '\\sup',
	'\\gcd',
]);

function wrapMath(editor: Editor, text: string): string {
	if (!isInsideMath(editor)) {
		return '$' + text + '$';
	}
	return text;
}

function mathInsertWithStops(editor: Editor, text: string, inMath: boolean) {
	if (inMath) {
		insertWithTabStops(editor, text);
	} else {
		// Outside math: wrap in $...$, no tab stops, cursor at end
		const wrapped = '$' + text.replace(/\{\}/g, '') + '$';
		const cursor = editor.getCursor();
		editor.replaceRange(wrapped, cursor);
		editor.setCursor({ line: cursor.line, ch: cursor.ch + wrapped.length });
	}
}

function insertAtCursor(editor: Editor, text: string) {
	const wrapped = wrapMath(editor, text);
	const cursor = editor.getCursor();
	editor.replaceRange(wrapped, cursor);
	editor.setCursor({
		line: cursor.line,
		ch: cursor.ch + wrapped.length,
	});
}

const commands: Record<string, CommandHandler> = {
	'math-mode': (editor) => {
		const cursor = editor.getCursor();
		editor.replaceRange('$$', cursor);
		editor.setCursor({ line: cursor.line, ch: cursor.ch + 1 });
	},

	'math-display': (editor) => {
		const cursor = editor.getCursor();
		const text = '\n$$\n\n$$';
		editor.replaceRange(text, cursor);
		editor.setCursor({ line: cursor.line + 2, ch: 0 });
	},

	'math-insert': (editor, args) => {
		const inMath = isInsideMath(editor);

		// Special cases
		if (args === '\\cases') {
			mathInsertWithStops(editor, '\\begin{cases} {} & {} \\\\\\ {} & {} \\end{cases}', inMath);
			return;
		}

		// If args already contain braces or \begin, insert with tab stop support
		if (args.includes('{}') || args.includes('\\begin')) {
			mathInsertWithStops(editor, args, inMath);
			return;
		}

		// If args already have content in braces (e.g. \lim_{...}), insert as-is
		if (args.includes('{')) {
			insertAtCursor(editor, args);
			return;
		}

		// Check if the bare command needs braces added
		const cmd = args.split(/[^\\a-zA-Z]/)[0] || args;
		if (TWO_ARG.has(cmd)) {
			mathInsertWithStops(editor, args + '{}{}', inMath);
		} else if (ONE_ARG.has(cmd)) {
			mathInsertWithStops(editor, args + '{}', inMath);
		} else if (SUB_SUP.has(cmd)) {
			mathInsertWithStops(editor, args + '_{}^{}', inMath);
		} else if (SUB_ONLY.has(cmd)) {
			mathInsertWithStops(editor, args + '_{}', inMath);
		} else {
			insertAtCursor(editor, args);
		}
	},

	'math-delim': (editor, args) => {
		const parts = args.split(/\s+/);
		if (parts.length >= 2) {
			const [left, right] = parts;
			mathInsertWithStops(editor, `\\left${left} {} \\right${right}`, isInsideMath(editor));
		}
	},

	'command-sequence': (editor, args) => {
		const subCommands = args.split(';').map(s => s.trim()).filter(Boolean);
		for (const sub of subCommands) {
			const spaceIdx = sub.indexOf(' ');
			const cmd = spaceIdx === -1 ? sub : sub.slice(0, spaceIdx);
			const cmdArgs = spaceIdx === -1 ? '' : sub.slice(spaceIdx + 1);
			executeCommand(cmd, editor, cmdArgs);
		}
	},
};

const warned = new Set<string>();

export function executeCommand(name: string, editor: Editor, args: string): boolean {
	const handler = commands[name];
	if (!handler) {
		if (!warned.has(name)) {
			console.warn(`[lyx] unimplemented command: ${name}`);
			warned.add(name);
		}
		return false;
	}
	handler(editor, args);
	return true;
}
