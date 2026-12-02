/**
 * The quick pass: validate with the web store's readers, then screenshot the
 * store's KeyboardMock. About a minute on a runner, against several for the
 * JVM render, so the submitter sees something straight away.
 *
 * Env: STORE_DIR (docs/src/store), RENDER_DIR (request.json + payload from the
 * parse job), OUT_DIR. Writes OUT_DIR/report.json {ok, problems, notes, images}
 * and OUT_DIR/<id>.png (layouts also <id>-dark.png; icon packs a sheet of
 * their icons on a light and a dark board, sticker packs the store's grid;
 * sound, snippet and vocabulary packs nothing, though a vocabulary pack's
 * first cards go in the notes). Run `node build.mjs` first.
 *
 * For the types that came after themes and layouts, a reader's remark only
 * fails the pass when it says the app would refuse the file; the rest (a slot
 * this version lacks, a sample it ignores) are notes. Those readers mix the
 * two, and the app's importer is the real check where the full pass runs.
 *
 * The page gets the payload as a value through page.evaluate, never as HTML
 * source, and every network request is refused: a theme cannot load anything.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { ID_PATTERN, TYPES } from '../src/constants.ts';
import { pendingManifest } from '../src/pending.ts';
import type { Meta } from '../src/repo.ts';
import { checkedId, checkedType, env } from '../src/cli/io.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** Light and dark board for drawing a layout, close to WM Keyboard's defaults. */
export const LAYOUT_THEMES = {
	light: {
		id: 'preview-light', name: 'Light', dark: false,
		boardBackground: 0xffe8eaed, keyBackground: 0xffffffff, keyText: 0xff202124,
		modifierKeyBackground: 0xffd2d6dc, modifierKeyText: 0xff202124, enterKeyBackground: 0xff1a73e8,
		enterKeyText: 0xffffffff, accent: 0xff1a73e8, keyShape: 'ROUNDED',
	},
	dark: {
		id: 'preview-dark', name: 'Dark', dark: true,
		boardBackground: 0xff202124, keyBackground: 0xff3c4043, keyText: 0xffe8eaed,
		modifierKeyBackground: 0xff2d2f33, modifierKeyText: 0xffe8eaed, enterKeyBackground: 0xff8ab4f8,
		enterKeyText: 0xff202124, accent: 0xff8ab4f8, keyShape: 'ROUNDED',
	},
};

interface Readers {
	readTheme(text: string): { problems: string[]; spec: unknown };
	readLayout(text: string): { problems: string[]; layout: unknown };
	readSnippets(text: string): { problems: string[]; envelope: { snippets: unknown[] } };
	readSoundPack(bytes: Uint8Array): { problems: string[] };
	readStickerPack(bytes: Uint8Array): { problems: string[]; stickers: unknown[] };
	readIconPack(bytes: Uint8Array, known: ReadonlySet<string>): { problems: string[]; icons: { known: boolean }[] };
	readVocabulary(bytes: Uint8Array, name: string, maxWords?: number): Promise<{ words: { word: string; pos: string[]; senses: string[] }[]; total: number; problems: string[] }>;
	decodeManifestObject(raw: unknown): { manifest: { addons: { id: string }[] }; dropped: { reason: string }[] };
	ICON_SLOT_IDS: ReadonlySet<string>;
}

/** A reader's remark that means the app would not install the file. */
const FATAL = /refuse|lists no stickers/i;

type Shot = { kind: 'mock'; spec: unknown; layout: unknown; file: string } | { kind: 'pack'; type: 'icon_pack' | 'stickers'; file: string };

async function main() {
	const store = resolve(env('STORE_DIR'));
	const input = resolve(env('RENDER_DIR'));
	const out = resolve(env('OUT_DIR'));
	mkdirSync(out, { recursive: true });

	const request = JSON.parse(readFileSync(join(input, 'request.json'), 'utf8')) as { type: unknown; id: unknown; file: unknown };
	const type = checkedType(request.type);
	const id = checkedId(request.id);
	if (request.file !== TYPES[type].file) throw new Error('request.json names an unexpected file');
	const raw = readFileSync(join(input, TYPES[type].file));
	const text = TYPES[type].binary ? '' : raw.toString('utf8');

	const readers = (await import(pathToFileURL(join(here, 'dist', 'store-readers.mjs')).href)) as Readers;
	const problems: string[] = [];
	const notes: string[] = [];
	const sort = (remarks: string[]) => {
		for (const r of remarks) (FATAL.test(r) ? problems : notes).push(r);
	};
	const shots: Shot[] = [];
	try {
		switch (type) {
			case 'theme': {
				const read = readers.readTheme(text);
				problems.push(...read.problems);
				shots.push({ kind: 'mock', spec: read.spec, layout: null, file: `${id}.png` });
				break;
			}
			case 'layout': {
				const read = readers.readLayout(text);
				problems.push(...read.problems);
				shots.push({ kind: 'mock', spec: LAYOUT_THEMES.light, layout: read.layout, file: `${id}.png` });
				shots.push({ kind: 'mock', spec: LAYOUT_THEMES.dark, layout: read.layout, file: `${id}-dark.png` });
				break;
			}
			case 'snippets': {
				const read = readers.readSnippets(text);
				sort(read.problems);
				if (!read.envelope.snippets.length) problems.push('The pack holds no snippets.');
				break;
			}
			case 'sound_pack':
				sort(readers.readSoundPack(raw).problems);
				break;
			case 'stickers': {
				const read = readers.readStickerPack(raw);
				sort(read.problems);
				shots.push({ kind: 'pack', type, file: `${id}.png` });
				break;
			}
			case 'icon_pack': {
				const read = readers.readIconPack(raw, readers.ICON_SLOT_IDS);
				sort(read.problems);
				if (!read.icons.some((i) => i.known)) problems.push('No icon in the pack is for a slot WM Keyboard has, so the app would install nothing.');
				shots.push({ kind: 'pack', type, file: `${id}.png` });
				break;
			}
			case 'vocabulary': {
				const read = await readers.readVocabulary(raw, TYPES.vocabulary.file, 5);
				sort(read.problems);
				if (!read.total) problems.push('The pack holds no words.');
				// Nothing to draw, so the first cards stand in for a preview.
				const cards = read.words.map((w) => `${w.word}${w.pos[0] ? ` (${w.pos[0]})` : ''}${w.senses[0] ? `: ${w.senses[0].slice(0, 80)}` : ''}`);
				if (cards.length) notes.push(`${read.total} words. The first: ${cards.join('; ')}.`);
				break;
			}
		}
	} catch (e) {
		problems.push(`The web store cannot read it: ${(e as Error).message}`);
		shots.length = 0;
	}

	// The manifest the pending branch will carry has to decode in the store too.
	const meta: Meta = { id, type, name: id, description: '', tags: [], license: 'CC0-1.0', basedOn: null, version: '1.0.0', submitter: { login: 'pending', id: 0 }, issues: [], createdAt: '', updatedAt: '', previews: ['preview.png'] };
	const decoded = readers.decodeManifestObject(pendingManifest(meta, raw, 0));
	for (const d of decoded.dropped) problems.push(`The store would drop the manifest entry: ${d.reason}`);
	if (!decoded.manifest.addons.some((a) => a.id === id && ID_PATTERN.test(a.id))) problems.push('The store does not list the addon from its manifest.');

	const images: string[] = [];
	if (shots.length) {
		const css = readFileSync(join(store, 'store.css'), 'utf8');
		const script = readFileSync(join(here, 'dist', 'page.js'), 'utf8');
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage({ viewport: { width: 480, height: 900 }, deviceScaleFactor: 2, javaScriptEnabled: true });
			await page.route('**/*', (route) => route.abort());
			await page.setContent(
				`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style><style>
				:root{--st-radius:0;--st-card-border:transparent;--sl-font:system-ui,sans-serif}
				body{margin:0;background:#fff}.st-kb{max-width:none;border:0}
				.st-pack-shot{width:480px;padding:8px;box-sizing:border-box;background:#fff}
				.ip-sheet{padding:12px;font:13px/1.3 system-ui,sans-serif;color:#202124}
				.ip-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 2px 10px}
				.ip-head b{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
				.ip-head span{color:#5f6368;white-space:nowrap}
				.ip-board{border-radius:12px;padding:8px;margin-top:8px}
				.ip-light{background:#e8eaed;color:#202124}.ip-light .ip-key{background:#fff}
				.ip-dark{background:#202124;color:#e8eaed}.ip-dark .ip-key{background:#3c4043}
				.ip-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:6px}
				.ip-key{aspect-ratio:1;border-radius:8px;display:flex;align-items:center;justify-content:center}
				.ip-art{display:block;width:24px;height:24px;object-fit:contain}
				.ip-mask{background:currentColor}
				.ip-svg svg{display:block;width:100%;height:100%}
				.ip-svg svg:not([fill]){fill:currentColor}
				*,*::before,*::after{animation:none!important;transition:none!important}
				</style></head><body><div id="root"></div></body></html>`,
			);
			await page.addScriptTag({ content: script });
			for (const shot of shots) {
				try {
					if (shot.kind === 'mock') {
						await page.evaluate(([spec, layout]) => window.renderMock(spec, layout), [shot.spec, shot.layout] as const);
					} else {
						await page.evaluate(([type, base64]) => window.renderPack(type, base64), [shot.type, raw.toString('base64')] as const);
					}
					const board = page.locator(shot.kind === 'mock' ? '.st-kb' : '.st-pack-shot').first();
					await board.waitFor({ timeout: 5000 });
					// Stickers and raster icons are <img>s on blob: URLs; wait for them to decode.
					// Raster icons also wait for the stencil test that decides whether they take a tint.
					await page.waitForFunction(() => [...document.images].every((img) => img.complete) && !document.querySelector('[data-pending]'), undefined, { timeout: 10000 });
					await page.waitForTimeout(250);
					await board.screenshot({ path: join(out, shot.file) });
					images.push(shot.file);
				} catch (e) {
					problems.push(`The web preview did not draw: ${(e as Error).message.split('\n')[0]}`);
				}
			}
		} finally {
			await browser.close();
		}
	}

	// Sound, snippet and vocabulary packs draw nothing; every other type has to have drawn.
	const report = { ok: problems.length === 0 && images.length === shots.length, problems, notes, images };
	writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
	console.log(JSON.stringify(report));
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});

declare global {
	interface Window {
		renderMock(spec: unknown, layout: unknown): void;
		renderPack(type: 'icon_pack' | 'stickers', base64: string): void;
	}
}
