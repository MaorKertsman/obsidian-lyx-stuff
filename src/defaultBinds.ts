import cuaBind from './binds/cua.bind';
import designBind from './binds/design.bind';
import environmentsBind from './binds/environments.bind';
import lettersBind from './binds/letters.bind';
import retroactiveBind from './binds/retroactive.bind';
import symbolsBind from './binds/symbols.bind';
import userBind from './binds/user.bind';
import { Binding, FileResolver, parseBindFile } from './bindings';

const fileMap: Record<string, string> = {
	'cua.bind': cuaBind,
	'design.bind': designBind,
	'environments.bind': environmentsBind,
	'letters.bind': lettersBind,
	'retroactive.bind': retroactiveBind,
	'symbols.bind': symbolsBind,
	'user.bind': userBind,
};

const resolver: FileResolver = (filename: string) => fileMap[filename] ?? null;

export function loadDefaultBindings(): Binding[] {
	// cua.bind is the entry point — it includes others via \bind_file
	// user.bind contains \unbind and \bind overrides, parsed in sequence
	const combined = cuaBind + '\n' + userBind;
	return parseBindFile(combined, resolver);
}

export function parseCustomBindings(content: string, defaults: Binding[]): Binding[] {
	return parseBindFile(content, undefined, defaults);
}
