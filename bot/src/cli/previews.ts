/**
 * Puts panel pictures drawn by quick/plugin.ts (PLUGIN_IDS) beside plugins
 * that are already published: the write half of plugin-previews.yml.
 *
 * Env: IMAGES_DIR, holding <id>.png and <id>-dark.png. A plugin with no
 * picture there keeps what it has. The manifest and README are regenerated.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_REPO_SLUG, TYPES } from '../constants.ts';
import { buildManifest, buildReadme, manifestText } from '../manifest.ts';
import { collectImages, writeAddonFolder } from '../pending.ts';
import { readPublished } from '../repo.ts';
import { env, main, REPO_ROOT } from './io.ts';

main(async () => {
	const dir = env('IMAGES_DIR');
	const repo = process.env.GITHUB_REPOSITORY || DEFAULT_REPO_SLUG;
	for (const p of readPublished(REPO_ROOT)) {
		if (p.meta.type !== 'plugin') continue;
		const images = collectImages(dir, p.meta.id);
		if (!images.length) continue;
		const target = join(REPO_ROOT, p.dir);
		writeAddonFolder(target, { ...p.meta, previews: images.map((i) => i.name) }, readFileSync(join(target, TYPES.plugin.file)), images);
		console.log(`${p.meta.id}: ${images.map((i) => i.name).join(', ')}`);
	}
	const all = readPublished(REPO_ROOT);
	writeFileSync(join(REPO_ROOT, 'wmkeyboard-repo.json'), manifestText(buildManifest(REPO_ROOT, all, repo)));
	writeFileSync(join(REPO_ROOT, 'README.md'), buildReadme(all, repo));
});
