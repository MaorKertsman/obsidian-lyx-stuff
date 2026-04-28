import { App, Modal, PluginSettingTab, Setting } from "obsidian";
import MyPlugin from "./main";
import { Binding, KeyCombo, sequenceKey } from "./bindings";
import { loadDefaultBindings } from "./defaultBinds";

export interface MyPluginSettings {
	enabled: boolean;
	customBindings: string;
}

export const DEFAULT_SETTINGS: MyPluginSettings = {
	enabled: true,
	customBindings: '',
}

export function formatKeyCombo(seq: KeyCombo[]): string {
	return seq.map(c => {
		const parts: string[] = [];
		if (c.ctrl) parts.push('Ctrl');
		if (c.alt) parts.push('Alt');
		if (c.shift) parts.push('Shift');
		parts.push(c.key.length === 1 ? c.key.toUpperCase() : c.key);
		return parts.join('+');
	}).join(' → ');
}

export function formatCommand(b: Binding): string {
	if (b.command === 'math-insert') return b.args;
	if (b.command === 'math-delim') return '\\left' + b.args.replace(/\s+/, ' \\right');
	if (b.command === 'command-sequence') {
		const m = b.args.match(/math-insert\s+([^;]+)/);
		if (m?.[1]) return m[1].trim();
	}
	return b.command + (b.args ? ' ' + b.args : '');
}

/** Modal to add or edit a single binding */
class BindingEditModal extends Modal {
	private keyStr: string;
	private command: string;
	private args: string;
	private onSave: (keyStr: string, command: string, args: string) => void;

	constructor(app: App, initial: { keyStr: string; command: string; args: string } | null, onSave: (keyStr: string, command: string, args: string) => void) {
		super(app);
		this.keyStr = initial?.keyStr ?? '';
		this.command = initial?.command ?? 'math-insert';
		this.args = initial?.args ?? '';
		this.onSave = onSave;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h3', { text: this.keyStr ? 'Edit Binding' : 'Add Binding' });

		new Setting(contentEl)
			.setName('Key sequence')
			.setDesc('LyX format: C=Ctrl, M=Alt, S=Shift. E.g. "M-a" or "M-m M-a"')
			.addText(text => text
				.setPlaceholder('M-a')
				.setValue(this.keyStr)
				.onChange(v => this.keyStr = v));

		new Setting(contentEl)
			.setName('Command')
			.addDropdown(dd => dd
				.addOptions({
					'math-insert': 'math-insert',
					'math-mode': 'math-mode',
					'math-display': 'math-display',
					'math-delim': 'math-delim',
					'command-sequence': 'command-sequence',
				})
				.setValue(this.command)
				.onChange(v => this.command = v));

		new Setting(contentEl)
			.setName('Arguments')
			.setDesc('E.g. \\alpha, \\frac, ( ) for delim pairs')
			.addText(text => {
				text.inputEl.style.width = '300px';
				text.setPlaceholder('\\alpha')
					.setValue(this.args)
					.onChange(v => this.args = v);
			});

		new Setting(contentEl)
			.addButton(btn => btn
				.setButtonText('Save')
				.setCta()
				.onClick(() => {
					if (this.keyStr.trim()) {
						this.onSave(this.keyStr.trim(), this.command, this.args);
						this.close();
					}
				}))
			.addButton(btn => btn
				.setButtonText('Cancel')
				.onClick(() => this.close()));
	}

	onClose() {
		this.contentEl.empty();
	}
}

/** Modal for managing all bindings (opened via command) */
export class BindingsManagerModal extends Modal {
	private plugin: MyPlugin;
	private searchQuery = '';

	constructor(app: App, plugin: MyPlugin) {
		super(app);
		this.plugin = plugin;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Math Shortcut Bindings' });

		// --- Search and Add ---
		const controlsEl = contentEl.createDiv({ cls: 'lyx-binding-controls' });
		controlsEl.style.display = 'flex';
		controlsEl.style.gap = '8px';
		controlsEl.style.marginBottom = '12px';
		controlsEl.style.alignItems = 'center';

		const searchInput = controlsEl.createEl('input', { type: 'text', placeholder: 'Search bindings...' });
		searchInput.style.flex = '1';
		searchInput.style.padding = '6px 10px';
		searchInput.value = this.searchQuery;
		searchInput.addEventListener('input', () => {
			this.searchQuery = searchInput.value;
			renderTable();
		});

		const addBtn = controlsEl.createEl('button', { text: '+ Add binding' });
		addBtn.style.whiteSpace = 'nowrap';
		addBtn.addEventListener('click', () => {
			new BindingEditModal(this.app, null, async (keyStr, command, args) => {
				await this.addCustomBinding(keyStr, command, args);
				renderTable();
			}).open();
		});

		// --- Bindings table ---
		const tableContainer = contentEl.createDiv({ cls: 'lyx-binding-table' });
		tableContainer.style.maxHeight = '60vh';
		tableContainer.style.overflowY = 'auto';

		const renderTable = () => {
			tableContainer.empty();
			const bindings = this.plugin.getBindings();
			const defaults = loadDefaultBindings();
			const defaultKeys = new Set(defaults.map(b => sequenceKey(b.sequence)));

			const query = this.searchQuery.toLowerCase();
			const filtered = bindings.filter(b => {
				if (!query) return true;
				const keys = formatKeyCombo(b.sequence).toLowerCase();
				const cmd = formatCommand(b).toLowerCase();
				const raw = (b.command + ' ' + b.args).toLowerCase();
				return keys.includes(query) || cmd.includes(query) || raw.includes(query);
			});

			if (filtered.length === 0) {
				tableContainer.createEl('p', { text: 'No bindings match your search.' });
				return;
			}

			const table = tableContainer.createEl('table', { cls: 'lyx-bindings' });
			table.style.width = '100%';
			table.style.borderCollapse = 'collapse';
			table.style.fontSize = '13px';

			const thead = table.createEl('thead');
			const headerRow = thead.createEl('tr');
			for (const h of ['Keys', 'Action', '']) {
				const th = headerRow.createEl('th', { text: h });
				th.style.textAlign = 'left';
				th.style.padding = '6px 8px';
				th.style.borderBottom = '1px solid var(--background-modifier-border)';
			}

			const tbody = table.createEl('tbody');
			for (const b of filtered) {
				const tr = tbody.createEl('tr');
				tr.style.borderBottom = '1px solid var(--background-modifier-border-hover)';

				const keysTd = tr.createEl('td');
				keysTd.style.padding = '5px 8px';
				keysTd.style.whiteSpace = 'nowrap';
				const kbd = keysTd.createEl('kbd', { text: formatKeyCombo(b.sequence) });
				kbd.style.padding = '2px 6px';
				kbd.style.borderRadius = '3px';
				kbd.style.fontSize = '12px';
				kbd.style.background = 'var(--background-secondary)';
				kbd.style.border = '1px solid var(--background-modifier-border)';

				const cmdTd = tr.createEl('td', { text: formatCommand(b) });
				cmdTd.style.padding = '5px 8px';
				cmdTd.style.fontFamily = 'monospace';
				cmdTd.style.fontSize = '12px';

				const actionsTd = tr.createEl('td');
				actionsTd.style.padding = '5px 8px';
				actionsTd.style.textAlign = 'right';
				actionsTd.style.whiteSpace = 'nowrap';

				const seqKey = sequenceKey(b.sequence);

				const editBtn = actionsTd.createEl('button', { text: 'Edit' });
				editBtn.style.marginRight = '4px';
				editBtn.style.fontSize = '12px';
				editBtn.addEventListener('click', () => {
					new BindingEditModal(this.app, {
						keyStr: seqKey,
						command: b.command,
						args: b.args,
					}, async (keyStr, command, args) => {
						await this.editBinding(seqKey, keyStr, command, args);
						renderTable();
					}).open();
				});

				const removeBtn = actionsTd.createEl('button', { text: 'Remove' });
				removeBtn.style.fontSize = '12px';
				removeBtn.addEventListener('click', async () => {
					if (defaultKeys.has(seqKey)) {
						await this.unbindKey(seqKey);
					} else {
						await this.removeCustomBinding(seqKey);
					}
					renderTable();
				});
			}

			// Count display
			const countEl = tableContainer.createEl('p');
			countEl.style.fontSize = '12px';
			countEl.style.color = 'var(--text-muted)';
			countEl.style.marginTop = '8px';
			countEl.textContent = `${filtered.length} of ${bindings.length} bindings`;
		};

		renderTable();
	}

	onClose() {
		this.contentEl.empty();
	}

	private async addCustomBinding(keyStr: string, command: string, args: string) {
		const escaped = (command + (args ? ' ' + args : '')).replace(/\\/g, '\\\\');
		const line = `\\bind "${keyStr}" "${escaped}"`;
		const current = this.plugin.settings.customBindings.trim();
		this.plugin.settings.customBindings = current ? current + '\n' + line : line;
		await this.plugin.saveSettings();
		this.plugin.reloadBindings();
	}

	private async editBinding(oldSeqKey: string, newKeyStr: string, command: string, args: string) {
		const lines = this.plugin.settings.customBindings.split('\n').filter(l => {
			const m = l.trim().match(/^\\(?:bind|unbind)\s+"([^"]+)"/);
			return !(m && m[1] === oldSeqKey);
		});

		const escaped = (command + (args ? ' ' + args : '')).replace(/\\/g, '\\\\');
		lines.push(`\\bind "${newKeyStr}" "${escaped}"`);

		this.plugin.settings.customBindings = lines.filter(Boolean).join('\n');
		await this.plugin.saveSettings();
		this.plugin.reloadBindings();
	}

	private async unbindKey(seqKey: string) {
		const lines = this.plugin.settings.customBindings.split('\n').filter(l => {
			const m = l.trim().match(/^\\(?:bind|unbind)\s+"([^"]+)"/);
			return !(m && m[1] === seqKey);
		});
		lines.push(`\\unbind "${seqKey}" ""`);

		this.plugin.settings.customBindings = lines.filter(Boolean).join('\n');
		await this.plugin.saveSettings();
		this.plugin.reloadBindings();
	}

	private async removeCustomBinding(seqKey: string) {
		const lines = this.plugin.settings.customBindings.split('\n').filter(l => {
			const m = l.trim().match(/^\\bind\s+"([^"]+)"/);
			return !(m && m[1] === seqKey);
		});

		this.plugin.settings.customBindings = lines.filter(Boolean).join('\n');
		await this.plugin.saveSettings();
		this.plugin.reloadBindings();
	}
}

export class LyxSettingTab extends PluginSettingTab {
	plugin: MyPlugin;

	constructor(app: App, plugin: MyPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'LyX Math Shortcuts' });

		new Setting(containerEl)
			.setName('Enabled')
			.setDesc('Enable or disable all math shortcut bindings.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.enabled)
				.onChange(async (value) => {
					this.plugin.settings.enabled = value;
					await this.plugin.saveSettings();
					this.plugin.updateKeyHandler();
				}));

		// --- Raw custom bindings (collapsed) ---
		const detailsEl = containerEl.createEl('details');
		detailsEl.style.marginTop = '20px';
		const summary = detailsEl.createEl('summary', { text: 'Raw custom bindings (advanced)' });
		summary.style.cursor = 'pointer';
		summary.style.color = 'var(--text-muted)';

		new Setting(detailsEl)
			.setDesc('Additional bindings in LyX .bind format. These override the defaults.')
			.addTextArea(text => {
				text.inputEl.rows = 10;
				text.inputEl.cols = 60;
				text.inputEl.style.fontFamily = 'monospace';
				text.inputEl.style.fontSize = '12px';
				text.inputEl.style.width = '100%';
				text
					.setPlaceholder('\\bind "C-m" "math-mode"\n\\unbind "C-S-m" "math-display"')
					.setValue(this.plugin.settings.customBindings)
					.onChange(async (value) => {
						this.plugin.settings.customBindings = value;
						await this.plugin.saveSettings();
						this.plugin.reloadBindings();
					});
			});
	}
}
