import { Editor } from 'obsidian';
import { PLACEHOLDER } from './tabstops';

/**
 * Find the boundary (start offset, end offset) of the innermost matrix
 * environment surrounding the cursor. Returns null if not inside a matrix.
 */
function getMatrixBounds(editor: Editor): { start: number; end: number } | null {
	const content = editor.getValue();
	const offset = editor.posToOffset(editor.getCursor());
	const before = content.slice(0, offset);

	// Find the last unmatched \begin{env} before cursor
	let depth = 0;
	let lastBeginIdx = -1;
	let searchPos = 0;
	while (searchPos < before.length) {
		const beginMatch = before.slice(searchPos).match(BEGIN_REGEX);
		const endMatch = before.slice(searchPos).match(END_REGEX);

		const beginIdx = beginMatch ? searchPos + beginMatch.index! : Infinity;
		const endIdx = endMatch ? searchPos + endMatch.index! : Infinity;

		if (beginIdx === Infinity && endIdx === Infinity) break;

		if (beginIdx < endIdx) {
			depth++;
			if (depth === 1) lastBeginIdx = beginIdx;
			searchPos = beginIdx + beginMatch![0].length;
		} else {
			depth--;
			if (depth === 0) lastBeginIdx = -1;
			searchPos = endIdx + endMatch![0].length;
		}
	}

	if (depth <= 0 || lastBeginIdx === -1) return null;

	// Find the matching \end{env} after cursor
	const after = content.slice(offset);
	let endDepth = 1;
	let endSearchPos = 0;
	while (endSearchPos < after.length) {
		const beginMatch = after.slice(endSearchPos).match(BEGIN_REGEX);
		const endMatch = after.slice(endSearchPos).match(END_REGEX);

		const beginIdx = beginMatch ? endSearchPos + beginMatch.index! : Infinity;
		const endIdx = endMatch ? endSearchPos + endMatch.index! : Infinity;

		if (beginIdx === Infinity && endIdx === Infinity) break;

		if (endIdx <= beginIdx) {
			endDepth--;
			if (endDepth === 0) {
				return { start: lastBeginIdx, end: offset + endIdx + endMatch![0].length };
			}
			endSearchPos = endIdx + endMatch![0].length;
		} else {
			endDepth++;
			endSearchPos = beginIdx + beginMatch![0].length;
		}
	}

	return null;
}

/**
 * Check if the next placeholder in the document is inside the current matrix.
 */
export function isNextPlaceholderInMatrix(editor: Editor): boolean {
	const bounds = getMatrixBounds(editor);
	if (!bounds) return false;

	const content = editor.getValue();
	const cursorOffset = editor.posToOffset(editor.getCursor());
	let idx = content.indexOf(PLACEHOLDER, cursorOffset);
	if (idx === -1) idx = content.indexOf(PLACEHOLDER);
	if (idx === -1) return false;

	return idx >= bounds.start && idx < bounds.end;
}

const MATRIX_ENVS = [
	'pmatrix', 'bmatrix', 'vmatrix', 'Bmatrix', 'Vmatrix', 'matrix',
	'array', 'cases',
];

const BEGIN_REGEX = new RegExp(
	'\\\\begin\\{(' + MATRIX_ENVS.join('|') + ')\\}'
);
const END_REGEX = new RegExp(
	'\\\\end\\{(' + MATRIX_ENVS.join('|') + ')\\}'
);

/**
 * Check if cursor is inside a matrix/array environment.
 * Returns true if between \begin{env} and \end{env}.
 */
export function isInsideMatrix(editor: Editor): boolean {
	const content = editor.getValue();
	const offset = editor.posToOffset(editor.getCursor());
	const before = content.slice(0, offset);

	// Count unmatched \begin{env} before cursor
	let depth = 0;
	let searchPos = 0;
	while (searchPos < before.length) {
		const beginMatch = before.slice(searchPos).match(BEGIN_REGEX);
		const endMatch = before.slice(searchPos).match(END_REGEX);

		const beginIdx = beginMatch ? searchPos + beginMatch.index! : Infinity;
		const endIdx = endMatch ? searchPos + endMatch.index! : Infinity;

		if (beginIdx === Infinity && endIdx === Infinity) break;

		if (beginIdx < endIdx) {
			depth++;
			searchPos = beginIdx + beginMatch![0].length;
		} else {
			depth--;
			searchPos = endIdx + endMatch![0].length;
		}
	}

	return depth > 0;
}

/**
 * Insert ` & ` for a new column in a matrix.
 */
export function matrixNewColumn(editor: Editor) {
	const cursor = editor.getCursor();
	editor.replaceRange(' & ', cursor);
	editor.setCursor({ line: cursor.line, ch: cursor.ch + 3 });
}

/**
 * Insert ` \\ ` for a new row in a matrix.
 */
export function matrixNewRow(editor: Editor) {
	const cursor = editor.getCursor();
	editor.replaceRange(' \\\\ ', cursor);
	editor.setCursor({ line: cursor.line, ch: cursor.ch + 4 });
}
