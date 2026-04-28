export interface KeyCombo {
	ctrl: boolean;
	alt: boolean;
	shift: boolean;
	key: string;
}

export interface Binding {
	sequence: KeyCombo[];
	command: string;
	args: string;
}

function parseKeyCombo(token: string): KeyCombo {
	const parts = token.split('-');
	const key = parts.pop()!;
	const modifiers = new Set(parts);
	return {
		ctrl: modifiers.has('C'),
		alt: modifiers.has('M'),
		shift: modifiers.has('S'),
		key: key.toLowerCase(),
	};
}

export function sequenceKey(seq: KeyCombo[]): string {
	return seq.map(c => {
		const mods = [c.ctrl ? 'C' : '', c.alt ? 'M' : '', c.shift ? 'S' : ''].filter(Boolean).join('-');
		return mods ? `${mods}-${c.key}` : c.key;
	}).join(' ');
}

export type FileResolver = (filename: string) => string | null;

export function parseBindFile(content: string, resolver?: FileResolver, initial?: Binding[]): Binding[] {
	const bindings: Binding[] = initial ? [...initial] : [];

	for (const line of content.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('Format ')) continue;

		// \bind_file
		const fileMatch = trimmed.match(/^\\bind_file\s+(.+)$/);
		if (fileMatch?.[1] && resolver) {
			const included = resolver(fileMatch[1].trim());
			if (included) {
				bindings.push(...parseBindFile(included, resolver));
			}
			continue;
		}

		// \unbind
		const unbindMatch = trimmed.match(/^\\unbind\s+"([^"]+)"\s+"([^"]*)"$/);
		if (unbindMatch?.[1]) {
			const keyStr = unbindMatch[1];
			const sequence = keyStr.split(/\s+/).map(parseKeyCombo);
			const seqKey = sequenceKey(sequence);
			const idx = bindings.findIndex(b => sequenceKey(b.sequence) === seqKey);
			if (idx !== -1) {
				bindings.splice(idx, 1);
			}
			continue;
		}

		// \bind
		const bindMatch = trimmed.match(/^\\bind\s+"([^"]+)"\s+"([^"]+)"$/);
		if (!bindMatch) continue;

		const keyStr = bindMatch[1]!;
		const cmdStr = bindMatch[2]!;
		const sequence = keyStr.split(/\s+/).map(parseKeyCombo);
		const unescaped = cmdStr.replace(/\\\\/g, '\\');
		const spaceIdx = unescaped.indexOf(' ');
		const command = spaceIdx === -1 ? unescaped : unescaped.slice(0, spaceIdx);
		const args = spaceIdx === -1 ? '' : unescaped.slice(spaceIdx + 1);

		// Override existing binding for same sequence
		const seqKey = sequenceKey(sequence);
		const existingIdx = bindings.findIndex(b => sequenceKey(b.sequence) === seqKey);
		if (existingIdx !== -1) {
			bindings[existingIdx] = { sequence, command, args };
		} else {
			bindings.push({ sequence, command, args });
		}
	}

	return bindings;
}

function keyFromEvent(evt: KeyboardEvent): string {
	// Always use evt.code for letters and digits — evt.key changes with keyboard language
	if (evt.code.startsWith('Key')) {
		return evt.code.slice(3).toLowerCase(); // "KeyW" → "w"
	}
	if (evt.code.startsWith('Digit')) {
		return evt.code.slice(5); // "Digit8" → "8"
	}
	return evt.key.toLowerCase();
}

export function matchKeyEvent(evt: KeyboardEvent, combo: KeyCombo): boolean {
	return (
		evt.ctrlKey === combo.ctrl &&
		evt.altKey === combo.alt &&
		evt.shiftKey === combo.shift &&
		keyFromEvent(evt) === combo.key
	);
}
