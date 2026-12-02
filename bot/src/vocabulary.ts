/**
 * A vocabulary pack (`.wmvocab.json`), read the way the app's VocabPackFile
 * reads it. The same rules as `tools/validate.py` in wmkeyboard-addon-repository.
 *
 * The app is forgiving with a pack: a word it can't key on is skipped, a
 * repeated one is dropped, and anything past 5,000 words is never read. A
 * submitter would rather hear about all three here than publish a pack with
 * fewer cards than its description promises. A file that doesn't read as a
 * pack at all is worse: the app's importer then tries it as a term,definition
 * list and installs whatever that makes of the JSON.
 */
import { readFileSync } from 'node:fs';

/** VocabPackFile.MAX_WORDS: the app reads no further. */
export const VOCAB_MAX_WORDS = 5_000;

/** VocabPackFile.normalizeLemma drops a longer headword. */
export const VOCAB_MAX_LEMMA = 64;

/** A language id as AddonRepoCodec and VocabPacks take one: `es`, `bn_rom`. */
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(_[a-z0-9]+)*$/;

const PACK_STRINGS = ['id', 'name', 'langId', 'description', 'sourceId', 'built'];
const WORD_STRINGS = ['respelling', 'rhymes', 'etymology', 'root', 'attested', 'wikipedia', 'mnemonic'];
const WORD_STRING_LISTS = ['pos', 'synonyms', 'antonyms', 'hypernyms', 'hyponyms', 'forms', 'hyphenation', 'sources'];
const SENSE_STRINGS = ['pos', 'definition', 'example'];
const SENSE_STRING_LISTS = ['synonyms', 'antonyms', 'tags'];

export interface VocabularyCheck {
	/** Why the app can't read it, or would cut it short. Empty when it reads. */
	problems: string[];
	warnings: string[];
	/** The cards the app ends up with. */
	cards: number;
	/** The language the file says it is in, when it says. */
	stated: string | null;
}

let languages: Set<string> | null = null;

/** The app's registered language ids, from bot/lang-ids.txt. */
export function knownLanguages(): Set<string> {
	if (!languages) {
		const text = readFileSync(new URL('../lang-ids.txt', import.meta.url), 'utf8');
		languages = new Set(text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')));
	}
	return languages;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStringList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** The fields of [record] whose shape VocabPackFile can't read. Absent and null are fine: they take the default. */
function shapeProblems(record: Record<string, unknown>, strings: string[], lists: string[]): string[] {
	const out: string[] = [];
	for (const field of strings) {
		const v = record[field];
		if (v != null && typeof v !== 'string') out.push(`${field} must be text`);
	}
	for (const field of lists) {
		const v = record[field];
		if (v != null && !isStringList(v)) out.push(`${field} must be a list of text`);
	}
	return out;
}

function wordProblems(word: Record<string, unknown>): string[] {
	if (typeof word.word !== 'string') return ['has no "word"'];
	const out = shapeProblems(word, WORD_STRINGS, WORD_STRING_LISTS);
	for (const field of ['ipa', 'audio']) {
		const v = word[field];
		if (v != null && !(isObject(v) && Object.values(v).every((x) => typeof x === 'string'))) out.push(`${field} must map an accent to text`);
	}
	for (const field of ['translations', 'family']) {
		const v = word[field];
		if (v != null && !isObject(v)) out.push(`${field} must be an object`);
	}
	if (word.origin != null && !(Array.isArray(word.origin) && word.origin.every(isObject))) out.push('origin must be a list of objects');
	const senses = word.senses;
	if (senses != null) {
		if (!Array.isArray(senses) || !senses.every(isObject)) out.push('senses must be a list of objects');
		else for (const sense of senses) out.push(...shapeProblems(sense, SENSE_STRINGS, SENSE_STRING_LISTS).map((p) => `sense ${p}`));
	}
	const triggers = word.triggers;
	if (triggers != null && !(Array.isArray(triggers) && triggers.every((t) => isObject(t) && typeof t.w === 'string'))) {
		out.push('triggers must be a list of objects, each with a "w"');
	}
	return out;
}

/** Checks a decoded `.wmvocab.json` whose `format` is already known to be `wmkeyboard-vocab`. */
export function checkVocabulary(json: Record<string, unknown>): VocabularyCheck {
	const problems: string[] = [];
	const warnings: string[] = [];
	const shape: string[] = [];
	for (const field of ['version', 'appVersion']) {
		if (json[field] != null && !Number.isInteger(json[field])) shape.push(`${field} must be a whole number`);
	}
	const pack = json.pack == null ? {} : json.pack;
	if (!isObject(pack)) shape.push('pack must be an object');
	else shape.push(...shapeProblems(pack, PACK_STRINGS, []).map((p) => `pack.${p}`));
	const words = json.words == null ? [] : json.words;
	if (!Array.isArray(words) || !words.every(isObject)) shape.push('words must be a list of objects');
	else {
		words.forEach((word, i) => {
			const label = typeof word.word === 'string' ? JSON.stringify(word.word.slice(0, 40)) : `#${i + 1}`;
			for (const p of wordProblems(word)) shape.push(`word ${label} ${p}`);
		});
	}
	const stated = isObject(pack) && typeof pack.langId === 'string' && pack.langId ? pack.langId : null;
	if (shape.length) {
		const shown = shape.slice(0, 5).join('; ') + (shape.length > 5 ? `; and ${shape.length - 5} more` : '');
		problems.push(`WM Keyboard can't read this as a vocabulary pack: ${shown}. Export the pack from the app again rather than editing the file by hand.`);
		return { problems, warnings, cards: 0, stated };
	}

	// VocabPackFile.normalizeLemma: trimmed, lowercased, single-spaced, at most 64 characters.
	const seen = new Set<string>();
	let unusable = 0;
	let repeated = 0;
	let undefinedWords = 0;
	for (const word of words as Record<string, unknown>[]) {
		const lemma = (word.word as string).trim().toLowerCase().replace(/\s+/g, ' ');
		if (!lemma || lemma.length > VOCAB_MAX_LEMMA) {
			unusable++;
			continue;
		}
		if (seen.has(lemma)) {
			repeated++;
			continue;
		}
		seen.add(lemma);
		const senses = (word.senses as Record<string, unknown>[] | undefined) ?? [];
		if (!senses.some((s) => typeof s.definition === 'string' && s.definition.trim())) undefinedWords++;
	}
	if (!seen.size) problems.push('The pack has no words. WM Keyboard refuses an empty pack.');
	else if (seen.size > VOCAB_MAX_WORDS) {
		problems.push(`The pack has ${seen.size} words. WM Keyboard reads the first ${VOCAB_MAX_WORDS} and never the rest, so split it into packs of up to ${VOCAB_MAX_WORDS}.`);
	}
	if (unusable) warnings.push(`${unusable} word${unusable === 1 ? ' is' : 's are'} blank or longer than ${VOCAB_MAX_LEMMA} characters, which the app skips.`);
	if (repeated) warnings.push(`${repeated} word${repeated === 1 ? ' repeats' : 's repeat'} an earlier one (ignoring case and spacing); the app keeps the first.`);
	if (undefinedWords) warnings.push(`${undefinedWords} word${undefinedWords === 1 ? ' has' : 's have'} no definition, so ${undefinedWords === 1 ? 'its card shows' : 'their cards show'} the word alone.`);
	return { problems, warnings, cards: Math.min(seen.size, VOCAB_MAX_WORDS), stated };
}
