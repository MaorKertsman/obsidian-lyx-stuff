import { App, FuzzySuggestModal } from 'obsidian';
import { Binding } from './bindings';

interface ShortcutEntry {
	keys: string;
	command: string;
	args: string;
	display: string;
}

function formatKeyCombo(binding: Binding): string {
	return binding.sequence.map(c => {
		const parts: string[] = [];
		if (c.ctrl) parts.push('Ctrl');
		if (c.alt) parts.push('Alt');
		if (c.shift) parts.push('Shift');
		parts.push(c.key.length === 1 ? c.key.toUpperCase() : c.key);
		return parts.join('+');
	}).join('  ');
}

function formatDisplay(binding: Binding): string {
	const keys = formatKeyCombo(binding);
	let desc = binding.args || binding.command;

	// Clean up common math-insert args for display
	if (binding.command === 'math-insert') {
		desc = binding.args;
	} else if (binding.command === 'command-sequence') {
		// Extract the math-insert part if present
		const mathMatch = binding.args.match(/math-insert\s+([^;]+)/);
		if (mathMatch?.[1]) {
			desc = mathMatch[1].trim();
		} else {
			desc = binding.command + ': ' + binding.args;
		}
	} else if (binding.command === 'math-delim') {
		desc = '\\left' + binding.args.replace(/\s+/, ' \\right');
	} else {
		desc = binding.command + (binding.args ? ' ' + binding.args : '');
	}

	return `${keys}  →  ${desc}`;
}

export class ShortcutModal extends FuzzySuggestModal<ShortcutEntry> {
	private entries: ShortcutEntry[];

	constructor(app: App, bindings: Binding[]) {
		super(app);
		this.setPlaceholder('Search shortcuts...');

		this.entries = bindings.map(b => ({
			keys: formatKeyCombo(b),
			command: b.command,
			args: b.args,
			display: formatDisplay(b),
		}));
	}

	getItems(): ShortcutEntry[] {
		return this.entries;
	}

	getItemText(item: ShortcutEntry): string {
		return item.display;
	}

	onChooseItem(item: ShortcutEntry): void {
		// Just close the modal, it's for reference only
	}
}
