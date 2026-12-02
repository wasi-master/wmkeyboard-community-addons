import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse as parseYaml } from 'yaml';
import { ADDON_TYPES, licensesFor, SUBMIT_MARKER, TYPES } from '../src/constants.ts';
import { adoptedType, fieldIdsFor, isTicked, parseIssueForm, SHARED_FIELD_IDS, splitTags, TEMPLATE_FILES, templateFields } from '../src/form.ts';
import { fixture, LABELS, TEMPLATES } from './helpers.ts';

describe('issue form templates', () => {
	for (const file of TEMPLATE_FILES) {
		const text = readFileSync(join(TEMPLATES, file), 'utf8');
		const fields = templateFields(text);
		const byId = Object.fromEntries(fields.map((f) => [f.id, f]));
		const type = ADDON_TYPES.find((t) => TYPES[t].template === file)!;

		it(`${file} has exactly the field ids the app pre-fills`, () => {
			assert.deepEqual(fields.map((f) => f.id).sort(), fieldIdsFor(type).sort());
		});

		it(`${file} uses the agreed field types`, () => {
			assert.equal(byId.payload!.type, 'textarea');
			assert.equal(byId.license!.type, 'dropdown');
			assert.equal(byId.rights!.type, 'checkboxes');
			for (const id of ['name', 'tags', 'updates', 'based_on']) assert.equal(byId[id]!.type, 'input', id);
			if (byId.language) assert.equal(byId.language.type, 'input');
		});

		it(`${file} offers its kind's licences and adds the submission and type labels`, () => {
			const doc = parseYaml(text) as { labels: string[]; body: { id?: string; attributes: { options?: unknown[] } }[] };
			const license = doc.body.find((b) => b.id === 'license')!;
			assert.deepEqual(license.attributes.options, [...licensesFor(type)]);
			assert.ok(doc.labels.includes('submission'));
			assert.ok(doc.labels.includes(`type:${type}`));
		});
	}

	it('asks only a vocabulary pack for its language', () => {
		assert.deepEqual(fieldIdsFor('vocabulary').sort(), [...SHARED_FIELD_IDS, 'language'].sort());
		for (const type of ADDON_TYPES.filter((t) => t !== 'vocabulary')) assert.ok(!fieldIdsFor(type).includes('language'), type);
		assert.equal(LABELS.get('Language'), 'language');
		assert.equal(LABELS.get('Vocabulary pack'), 'payload');
	});

	it('blank issues are off', () => {
		const config = parseYaml(readFileSync(join(TEMPLATES, 'config.yml'), 'utf8')) as { blank_issues_enabled: boolean };
		assert.equal(config.blank_issues_enabled, false);
	});
});

describe('parseIssueForm', () => {
	it('reads a rendered form back into field ids', () => {
		const { fields, problems } = parseIssueForm(fixture('theme-encoded.md'), LABELS);
		assert.deepEqual(problems, []);
		assert.equal(fields.name, 'Midnight Typewriter');
		assert.equal(fields.license, 'CC0-1.0');
		assert.equal(fields.updates, '');
		assert.equal(fields.based_on, '');
		assert.ok(fields.payload!.startsWith('wmkb:1:'));
		assert.ok(isTicked(fields.rights));
	});

	it('maps both templates\' payload labels to payload', () => {
		assert.equal(LABELS.get('Theme'), 'payload');
		assert.equal(LABELS.get('Layout'), 'payload');
	});

	it('refuses a heading typed twice', () => {
		const body = fixture('theme-encoded.md').replace('### Tags', '### License\n\nCC0-1.0\n\n### Tags');
		assert.match(parseIssueForm(body, LABELS).problems.join(), /more than once/);
	});

	it('refuses a body that is not a form', () => {
		assert.match(parseIssueForm('hello, please add my theme', LABELS).problems.join(), /not opened from a submission form/);
	});

	it('keeps unknown ### headings inside the answer they sit in', () => {
		const body = fixture('theme-encoded.md').replace('Cream keys', '### Inspiration\n\nCream keys');
		const { fields, problems } = parseIssueForm(body, LABELS);
		assert.deepEqual(problems, []);
		assert.match(fields.description!, /### Inspiration/);
	});

	it('handles Windows line endings', () => {
		assert.equal(parseIssueForm(fixture('theme-encoded.md').replace(/\n/g, '\r\n'), LABELS).fields.name, 'Midnight Typewriter');
	});
});

describe('field helpers', () => {
	it('reads a ticked or unticked box', () => {
		assert.equal(isTicked('- [x] I made this'), true);
		assert.equal(isTicked('- [ ] I made this'), false);
		assert.equal(isTicked(''), false);
	});
	it('splits, trims, lowercases and dedupes tags', () => {
		assert.deepEqual(splitTags('Dark, #retro,dark,\nMono '), ['dark', 'retro', 'mono']);
		assert.deepEqual(splitTags(''), []);
	});
});

describe('a submission filed through the API', () => {
	const form = (body: string) => parseIssueForm(body, LABELS);
	const filed = `<!-- wmkb-submit:plugin -->\n${fixture('theme-encoded.md')}`;

	it('names its type in a marker the bot adopts', () => {
		assert.equal(adoptedType(filed, form(filed)), 'plugin');
		assert.equal(SUBMIT_MARKER.exec('<!-- wmkb-submit:theme -->')?.[1], 'theme');
	});

	it('is adopted only with the marker first, a known type and a body that reads as a form', () => {
		assert.equal(adoptedType(fixture('theme-encoded.md'), form(fixture('theme-encoded.md'))), null);
		assert.equal(adoptedType('<!-- wmkb-submit:virus -->\n### Name\n\nx', form('### Name\n\nx')), null);
		assert.equal(adoptedType('<!-- wmkb-submit:plugin -->\nplease add my plugin', form('please add my plugin')), null);
		assert.equal(adoptedType(`hello\n${filed}`, form(filed)), null);
	});
});
