import { Editor } from 'obsidian';

export const PLACEHOLDER = '\u200B'; // zero-width space

const CLOSING_DELIMITERS = new Set(['}', ')', ']']);

export function insertWithTabStops(editor: Editor, text: string) {
	const withPlaceholders = text.replace(/\{\}/g, `{${PLACEHOLDER}}`);

	const cursor = editor.getCursor();
	editor.replaceRange(withPlaceholders + PLACEHOLDER, cursor);

	jumpToNextPlaceholder(editor);
}

export function jumpToNextPlaceholder(editor: Editor): boolean {
	const content = editor.getValue();
	const cursorOffset = editor.posToOffset(editor.getCursor());
	const idx = content.indexOf(PLACEHOLDER, cursorOffset);
	if (idx === -1) return false;

	const pos = editor.offsetToPos(idx);
	editor.replaceRange('', pos, { line: pos.line, ch: pos.ch + 1 });
	editor.setCursor(pos);
	return true;
}

export function hasPlaceholders(editor: Editor): boolean {
	return editor.getValue().includes(PLACEHOLDER);
}

/**
 * Jump past the next closing delimiter (}, ), ]) from the cursor.
 * Returns true if a delimiter was found and jumped past.
 */
export function jumpPastClosingDelimiter(editor: Editor): boolean {
	const cursor = editor.getCursor();
	const line = editor.getLine(cursor.line);

	// Look for the next closing delimiter or $ on the current line from cursor position
	for (let ch = cursor.ch; ch < line.length; ch++) {
		if (CLOSING_DELIMITERS.has(line.charAt(ch))) {
			editor.setCursor({ line: cursor.line, ch: ch + 1 });
			return true;
		}
		if (line[ch] === '$') {
			const skip = (ch + 1 < line.length && line[ch + 1] === '$') ? 2 : 1;
			editor.setCursor({ line: cursor.line, ch: ch + skip });
			return true;
		}
	}

	// For display math: check next lines for closing $$
	const lineCount = editor.lineCount();
	for (let ln = cursor.line + 1; ln < lineCount; ln++) {
		const nextLine = editor.getLine(ln);
		const trimmed = nextLine.trimStart();
		if (trimmed === '') continue;
		if (trimmed.startsWith('$$')) {
			const ch = nextLine.indexOf('$$');
			editor.setCursor({ line: ln, ch: ch + 2 });
			return true;
		}
		break;
	}

	return false;
}

/**
 * Check if cursor is inside a math context (between $ or $$ delimiters).
 */
export function isInsideMath(editor: Editor): boolean {
	const cursor = editor.getCursor();
	const content = editor.getValue();
	const offset = editor.posToOffset(cursor);

	let inDisplay = false;
	let inInline = false;
	let i = 0;

	while (i < offset) {
		if (content[i] === '\\' && i + 1 < content.length) {
			i += 2; // skip escaped char
			continue;
		}
		if (content[i] === '$') {
			if (i + 1 < content.length && content[i + 1] === '$') {
				inDisplay = !inDisplay;
				i += 2;
				continue;
			}
			if (!inDisplay) {
				inInline = !inInline;
			}
		}
		i++;
	}

	return inDisplay || inInline;
}

export function clearPlaceholders(editor: Editor) {
	const content = editor.getValue();
	if (content.includes(PLACEHOLDER)) {
		const cleaned = content.replace(new RegExp(PLACEHOLDER, 'g'), '');
		if (cleaned !== content) {
			const cursor = editor.getCursor();
			editor.setValue(cleaned);
			editor.setCursor(cursor);
		}
	}
}
