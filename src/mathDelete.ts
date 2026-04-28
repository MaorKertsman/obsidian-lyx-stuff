import { Editor } from 'obsidian';

/**
 * Smart delete in math mode: deletes whole LaTeX tokens instead of single chars.
 * Returns true if a token was deleted, false if normal backspace should proceed.
 */
export function mathDeleteBack(editor: Editor): boolean {
	const cursor = editor.getCursor();
	if (cursor.ch === 0 && cursor.line === 0) return false;

	const content = editor.getValue();
	const offset = editor.posToOffset(cursor);
	if (offset === 0) return false;

	// Look at what's before the cursor
	const before = content.slice(0, offset);

	// 1. Empty braces: {} → delete both
	if (before.endsWith('{}')) {
		deleteRange(editor, offset - 2, offset);
		return true;
	}

	// 2. Empty $$ (inline math) → delete both
	if (before.endsWith('$$') && (offset < 2 || content[offset - 3] !== '$') && (offset >= content.length || content[offset] !== '$')) {
		deleteRange(editor, offset - 2, offset);
		return true;
	}

	// 3. Closing brace } → find matching { and delete pair + command before it
	if (content[offset - 1] === '}') {
		return deleteMatchedBraces(editor, content, offset);
	}

	// 4. Closing paren/bracket after \right → delete \left...\right pair
	if (before.endsWith('\\right)') || before.endsWith('\\right]') || before.endsWith('\\right|') ||
		before.endsWith('\\right\\}') || before.endsWith('\\right.')) {
		return deleteLeftRightPair(editor, content, offset, before);
	}
	if (before.endsWith('\\right\\Vert')) {
		return deleteLeftRightPair(editor, content, offset, before);
	}
	if (before.endsWith('\\right\\rfloor') || before.endsWith('\\right\\rceil') ||
		before.endsWith('\\right\\rangle')) {
		return deleteLeftRightPair(editor, content, offset, before);
	}

	// 5. End of a \command → delete whole command
	if (/[a-zA-Z]$/.test(before)) {
		const cmdMatch = before.match(/\\[a-zA-Z]+$/);
		if (cmdMatch) {
			const cmdLen = cmdMatch[0].length;
			deleteRange(editor, offset - cmdLen, offset);
			return true;
		}
	}

	// 6. Subscript/superscript: _{ or ^{ at cursor-1 means we just entered it
	//    If cursor is right after _ or ^, delete it
	if (content[offset - 1] === '_' || content[offset - 1] === '^') {
		deleteRange(editor, offset - 1, offset);
		return true;
	}

	return false;
}

function deleteRange(editor: Editor, from: number, to: number) {
	const fromPos = editor.offsetToPos(from);
	const toPos = editor.offsetToPos(to);
	editor.replaceRange('', fromPos, toPos);
}

/**
 * When cursor is after }, find matching { and delete the whole construct.
 * e.g. \frac{x}{y} with cursor after final } → delete \frac{x}{y}
 */
function deleteMatchedBraces(editor: Editor, content: string, offset: number): boolean {
	// Find matching opening brace
	const openIdx = findMatchingOpen(content, offset - 1);
	if (openIdx === -1) return false;

	// Check what's before the opening brace
	const beforeOpen = content.slice(0, openIdx);

	// If there's a \command right before {, include it in deletion
	const cmdMatch = beforeOpen.match(/\\[a-zA-Z]+$/);

	// Check if this is the second {} of a two-arg command like \frac{}{}
	// by looking if there's another {} group right before the command
	let deleteFrom = cmdMatch ? openIdx - cmdMatch[0].length : openIdx;

	if (cmdMatch) {
		// Check if there are more {} groups after the command (e.g., \frac{a}{b})
		// Delete from command start to current position
		deleteRange(editor, deleteFrom, offset);
		return true;
	}

	// No command before — just delete the {} pair and contents
	// But check if there's a _ or ^ before the {
	if (openIdx > 0 && (content[openIdx - 1] === '_' || content[openIdx - 1] === '^')) {
		deleteRange(editor, openIdx - 1, offset);
		return true;
	}

	deleteRange(editor, openIdx, offset);
	return true;
}

/**
 * Find the index of the matching { for a } at the given position.
 */
function findMatchingOpen(content: string, closeIdx: number): number {
	let depth = 0;
	for (let i = closeIdx; i >= 0; i--) {
		if (content[i] === '}' && (i === 0 || content[i - 1] !== '\\')) {
			depth++;
		} else if (content[i] === '{' && (i === 0 || content[i - 1] !== '\\')) {
			depth--;
			if (depth === 0) return i;
		}
	}
	return -1;
}

/**
 * Delete a \left...\right pair.
 */
function deleteLeftRightPair(editor: Editor, content: string, offset: number, before: string): boolean {
	// Find \right start
	const rightMatch = before.match(/\\right(?:\\[a-zA-Z]+|[^\s])$/);
	if (!rightMatch) return false;
	const rightStart = offset - rightMatch[0].length;

	// Search backward for matching \left
	let depth = 0;
	let i = rightStart - 1;
	while (i >= 0) {
		// Check for \right (increase depth)
		if (content.slice(i).startsWith('\\right')) {
			depth++;
			i--;
			continue;
		}
		// Check for \left (decrease depth)
		if (content.slice(i).startsWith('\\left')) {
			if (depth === 0) {
				// Found the matching \left — delete from \left to end of \right
				deleteRange(editor, i, offset);
				return true;
			}
			depth--;
		}
		i--;
	}

	return false;
}
