import { MarkdownView, Plugin } from 'obsidian';
import { DEFAULT_SETTINGS, MyPluginSettings, LyxSettingTab, BindingsManagerModal } from "./settings";
import { Binding, matchKeyEvent } from "./bindings";
import { loadDefaultBindings, parseCustomBindings } from "./defaultBinds";
import { executeCommand } from "./commands";
import { hasPlaceholders, jumpToNextPlaceholder, jumpPastClosingDelimiter, isInsideMath, insertWithTabStops, PLACEHOLDER } from "./tabstops";
import { mathDeleteBack } from "./mathDelete";
import { isInsideMatrix, isNextPlaceholderInMatrix, matrixNewColumn, matrixNewRow } from "./matrixNav";
import { ShortcutModal } from "./shortcutModal";

const CHORD_TIMEOUT_MS = 1500;

// Map physical key codes to US-English characters for non-English keyboard layouts
const CODE_TO_CHAR: Record<string, string> = {
	'Backquote': '`', 'Minus': '-', 'Equal': '=',
	'BracketLeft': '[', 'BracketRight': ']', 'Backslash': '\\',
	'Semicolon': ';', 'Quote': "'",
	'Comma': ',', 'Period': '.', 'Slash': '/',
};
const SHIFT_CODE_TO_CHAR: Record<string, string> = {
	'Backquote': '~', 'Minus': '_', 'Equal': '+',
	'BracketLeft': '{', 'BracketRight': '}', 'Backslash': '|',
	'Semicolon': ':', 'Quote': '"',
	'Comma': '<', 'Period': '>', 'Slash': '?',
	'Digit1': '!', 'Digit2': '@', 'Digit3': '#', 'Digit4': '$',
	'Digit5': '%', 'Digit6': '^', 'Digit7': '&', 'Digit8': '*',
	'Digit9': '(', 'Digit0': ')',
};
function codeToEnglish(code: string, shift: boolean): string | null {
	if (code.startsWith('Key')) {
		const letter = code.slice(3).toLowerCase();
		return shift ? letter.toUpperCase() : letter;
	}
	if (code.startsWith('Digit')) {
		if (shift) return SHIFT_CODE_TO_CHAR[code] ?? null;
		return code.slice(5);
	}
	if (shift && SHIFT_CODE_TO_CHAR[code]) return SHIFT_CODE_TO_CHAR[code];
	return CODE_TO_CHAR[code] ?? null;
}

// Key combos that should only fire in math mode (conflict with system/Obsidian shortcuts)
const MATH_ONLY_KEYS = new Set([
	'C-M-i',  // Ctrl+Alt+I → dev console
]);

export default class MyPlugin extends Plugin {
	settings: MyPluginSettings;

	private bindings: Binding[] = [];
	private chordProgress: number = 0;
	private chordCandidates: Binding[] = [];
	private chordTimer: number | null = null;

	private keyHandler = (evt: KeyboardEvent) => {
		if (evt.repeat) return;
		if (!this.settings.enabled) return;
		let key = evt.key;
		if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return;

		// In math mode, remap non-English keyboard input to English (plain keys only, not Ctrl combos)
		let keyRemapped = false;
		if (!evt.ctrlKey && !evt.altKey && key.length === 1) {
			const english = codeToEnglish(evt.code, evt.shiftKey);
			if (english && key !== english) {
				const ed = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (ed && isInsideMath(ed)) {
					key = english;
					keyRemapped = true;
					evt.preventDefault();
					evt.stopPropagation();
				}
			}
		}

		// Enter in matrix: new row with \\
		if (key === 'Enter' && !evt.ctrlKey && !evt.altKey && !evt.shiftKey) {
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor && isInsideMath(editor) && isInsideMatrix(editor)) {
				evt.preventDefault();
				evt.stopPropagation();
				matrixNewRow(editor);
				return;
			}
		}

		// Smart backspace in math mode: delete whole tokens
		if (key === 'Backspace' && !evt.ctrlKey && !evt.altKey && !evt.shiftKey) {
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor && isInsideMath(editor) && mathDeleteBack(editor)) {
				evt.preventDefault();
				evt.stopPropagation();
				return;
			}
		}

		// Auto-pair delimiters with \left \right in math mode
		const DELIM_PAIRS: Record<string, string> = {
			'(': '\\left( {} \\right)',
			'[': '\\left[ {} \\right]',
			'{': '\\left\\{ {} \\right\\}',
			'|': '\\left| {} \\right|',
		};

		if (evt.ctrlKey && !evt.altKey) {
			const delimKey = codeToEnglish(evt.code, evt.shiftKey) ?? key;
			if (DELIM_PAIRS[delimKey]) {
				const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (editor && isInsideMath(editor)) {
					evt.preventDefault();
					evt.stopPropagation();
					insertWithTabStops(editor, DELIM_PAIRS[delimKey]);
					return;
				}
			}
		}

		// Auto-pair plain delimiters in math mode (without \left \right)
		const PLAIN_PAIRS: Record<string, string> = {
			'(': '({})',
			'[': '[{}]',
		};
		const plainPair = !evt.ctrlKey && !evt.altKey ? PLAIN_PAIRS[key] : undefined;
		if (plainPair) {
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor && isInsideMath(editor)) {
				evt.preventDefault();
				evt.stopPropagation();
				insertWithTabStops(editor, plainPair);
				return;
			}
		}

		// Auto-pair ^ and _ with {} in math mode
		if (!evt.ctrlKey && !evt.altKey && (key === '^' || key === '_')) {
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor && isInsideMath(editor)) {
				evt.preventDefault();
				evt.stopPropagation();
				insertWithTabStops(editor, key + '{}');
				return;
			}
		}

		// Tab navigation: placeholders → matrix column → delimiter jump
		if (key === 'Tab' && !evt.ctrlKey && !evt.altKey && !evt.shiftKey) {
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor) {
				const inMath = isInsideMath(editor);
				const inMatrix = inMath && isInsideMatrix(editor);

				if (inMatrix) {
					evt.preventDefault();
					evt.stopPropagation();
					// In matrix: consume nearby placeholder first, otherwise insert &
					if (hasPlaceholders(editor) && isNextPlaceholderInMatrix(editor)) {
						jumpToNextPlaceholder(editor);
					} else {
						matrixNewColumn(editor);
					}
					return;
				}

				if (jumpToNextPlaceholder(editor)) {
					evt.preventDefault();
					evt.stopPropagation();
					return;
				}
				if (inMath && jumpPastClosingDelimiter(editor)) {
					evt.preventDefault();
					evt.stopPropagation();
					return;
				}
			}
		}

		// Check math-only key restrictions
		if (this.chordProgress === 0 && MATH_ONLY_KEYS.size > 0) {
			const parts: string[] = [];
			if (evt.ctrlKey) parts.push('C');
			if (evt.altKey) parts.push('M');
			if (evt.shiftKey) parts.push('S');
			parts.push(key.toLowerCase());
			const combo = parts.join('-');
			if (MATH_ONLY_KEYS.has(combo)) {
				const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (!editor || !isInsideMath(editor)) {
					return; // let the system handle it
				}
			}
		}

		const candidates = this.chordProgress === 0 ? this.bindings : this.chordCandidates;
		const depth = this.chordProgress;

		const matched = candidates.filter(b => {
			const combo = b.sequence[depth];
			return combo !== undefined && b.sequence.length > depth && matchKeyEvent(evt, combo);
		});

		if (matched.length === 0) {
			this.resetChord();
			if (keyRemapped) {
				const ed = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (ed) {
					const cursor = ed.getCursor();
					ed.replaceRange(key, cursor);
					ed.setCursor({ line: cursor.line, ch: cursor.ch + key.length });
				}
			}
			return;
		}

		const exact = matched.find(b => b.sequence.length === depth + 1);
		if (exact && matched.length === 1) {
			this.resetChord();
			const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
			if (editor) {
				const handled = executeCommand(exact.command, editor, exact.args);
				if (handled) {
					evt.preventDefault();
					evt.stopPropagation();
				} else if (keyRemapped) {
					const cur = editor.getCursor();
					editor.replaceRange(key, cur);
					editor.setCursor({ line: cur.line, ch: cur.ch + key.length });
				}
			}
			return;
		}

		// For chord sequences (waiting for more keys), we must prevent default
		evt.preventDefault();
		evt.stopPropagation();

		// If there's an exact match but also longer sequences, wait for more input
		this.chordCandidates = matched;
		this.chordProgress = depth + 1;

		if (this.chordTimer !== null) window.clearTimeout(this.chordTimer);
		this.chordTimer = window.setTimeout(() => {
			// On timeout, execute exact match if available
			const exactOnTimeout = this.chordCandidates.find(b => b.sequence.length === this.chordProgress);
			if (exactOnTimeout) {
				const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (editor) {
					executeCommand(exactOnTimeout.command, editor, exactOnTimeout.args);
				}
			}
			this.resetChord();
		}, CHORD_TIMEOUT_MS);
	};

	private resetChord() {
		this.chordProgress = 0;
		this.chordCandidates = [];
		if (this.chordTimer !== null) {
			window.clearTimeout(this.chordTimer);
			this.chordTimer = null;
		}
	}

	getBindings(): Binding[] {
		return this.bindings;
	}

	reloadBindings() {
		const defaults = loadDefaultBindings();
		if (this.settings.customBindings.trim()) {
			this.bindings = parseCustomBindings(this.settings.customBindings, defaults);
		} else {
			this.bindings = defaults;
		}
		console.log(`[lyx] loaded ${this.bindings.length} bindings`);
	}

	updateKeyHandler() {
		if (this.settings.enabled) {
			window.removeEventListener('keydown', this.keyHandler, true);
			window.addEventListener('keydown', this.keyHandler, true);
		} else {
			window.removeEventListener('keydown', this.keyHandler, true);
			this.resetChord();
		}
	}

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new LyxSettingTab(this.app, this));
		this.reloadBindings();

		this.addCommand({
			id: 'show-shortcuts',
			name: 'Show math shortcuts',
			callback: () => {
				new ShortcutModal(this.app, this.bindings).open();
			}
		});

		this.addCommand({
			id: 'manage-bindings',
			name: 'Manage math bindings',
			callback: () => {
				new BindingsManagerModal(this.app, this).open();
			}
		});

		this.addCommand({
			id: 'toggle-shortcuts',
			name: 'Toggle math shortcuts',
			callback: async () => {
				this.settings.enabled = !this.settings.enabled;
				await this.saveSettings();
				this.updateKeyHandler();
			}
		});

		this.addCommand({
			id: 'enable-shortcuts',
			name: 'Enable math shortcuts',
			callback: async () => {
				this.settings.enabled = true;
				await this.saveSettings();
				this.updateKeyHandler();
			}
		});

		this.addCommand({
			id: 'disable-shortcuts',
			name: 'Disable math shortcuts',
			callback: async () => {
				this.settings.enabled = false;
				await this.saveSettings();
				this.updateKeyHandler();
			}
		});

		// Remove first to prevent double-registration on hot-reload
		window.removeEventListener('keydown', this.keyHandler, true);
		if (this.settings.enabled) {
			window.addEventListener('keydown', this.keyHandler, true);
		}
	}

	onunload() {
		window.removeEventListener('keydown', this.keyHandler, true);
		this.resetChord();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<MyPluginSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
