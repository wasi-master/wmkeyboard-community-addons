import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addPanelPictures, panelProblem, type PanelState } from '../src/panel.ts';

const state = (over: Partial<PanelState> = {}): PanelState => ({ version: 1, status: 'ready', ui: { root: [{ type: 'label' }] }, error: null, ...over });

describe('plugin panel preview', () => {
	it('draws a panel that opened', () => {
		assert.equal(panelProblem(state()), null);
	});

	it('says why a panel is not drawn', () => {
		assert.match(panelProblem(state({ status: 'no_panel', ui: { root: [] } }))!, /no panel/);
		assert.match(panelProblem(state({ error: { message: 'no host', file: 'main.py', line: 4 } }))!, /no host \(main\.py:4\)/);
		assert.match(panelProblem(state({ ui: { root: [] } }))!, /empty/);
	});

	it('keeps the verdict wmpy gave', () => {
		const passed = { ok: true, problems: [], notes: ['a'], images: [] };
		assert.deepEqual(addPanelPictures(passed, [], 'b'), { ok: true, problems: [], notes: ['a', 'b'], images: [] });
		const failed = { ok: false, problems: ['x'], images: [] };
		assert.deepEqual(addPanelPictures(failed, ['p.png'], null), { ok: false, problems: ['x'], notes: [], images: ['p.png'] });
	});
});
