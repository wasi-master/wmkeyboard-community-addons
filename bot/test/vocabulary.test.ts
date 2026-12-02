import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkVocabulary, knownLanguages, VOCAB_MAX_WORDS } from '../src/vocabulary.ts';

const pack = (words: unknown[], extra: Record<string, unknown> = {}) => ({ format: 'wmkeyboard-vocab', version: 1, pack: { name: 'P', langId: 'es' }, words, ...extra });

describe('checkVocabulary', () => {
	it('counts the cards the app keeps: trimmed, lowercased, once each', () => {
		const r = checkVocabulary(pack([{ word: 'Hablar', senses: [{ definition: 'to speak' }] }, { word: ' hablar ' }, { word: '' }, { word: 'comer' }]));
		assert.deepEqual(r.problems, []);
		assert.equal(r.cards, 2);
		assert.equal(r.stated, 'es');
		assert.match(r.warnings.join(' '), /1 word repeats/);
		assert.match(r.warnings.join(' '), /1 word is blank/);
		assert.match(r.warnings.join(' '), /1 word has no definition/);
	});

	it('refuses a field of a shape the app cannot read', () => {
		for (const word of [{ word: 'a', pos: 'verb' }, { pos: ['verb'] }, { word: 'a', senses: ['to be'] }, { word: 'a', triggers: [{ forms: [] }] }, { word: 'a', ipa: { us: 1 } }]) {
			assert.match(checkVocabulary(pack([word])).problems.join(), /can't read this/, JSON.stringify(word));
		}
		assert.match(checkVocabulary(pack([], { words: {} })).problems.join(), /words must be a list/);
		assert.match(checkVocabulary(pack([{ word: 'a' }], { version: '1' })).problems.join(), /version must be a whole number/);
	});

	it('takes null for a field, as the app takes its default', () => {
		assert.deepEqual(checkVocabulary(pack([{ word: 'a', pos: null, senses: null, family: null }])).problems, []);
	});

	it('refuses an empty pack and one the app would cut short', () => {
		assert.match(checkVocabulary(pack([])).problems.join(), /no words/);
		const many = Array.from({ length: VOCAB_MAX_WORDS + 1 }, (_, i) => ({ word: `w${i}`, senses: [{ definition: 'd' }] }));
		const r = checkVocabulary(pack(many));
		assert.match(r.problems.join(), /first 5000/);
		assert.equal(r.cards, VOCAB_MAX_WORDS);
	});

	it('knows the app\'s languages', () => {
		assert.ok(knownLanguages().has('es'));
		assert.ok(knownLanguages().has('bn_rom'));
		assert.ok(!knownLanguages().has('klingon'));
	});
});
