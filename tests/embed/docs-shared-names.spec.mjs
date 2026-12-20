// tests/embed/docs-shared-names.spec.mjs: Node Specs entries whose node
// name exists under more than one library/nodegroup (pbrlib's BSDF/EDF/VDF
// `mix`, `add` and `multiply` next to stdlib's compositing/math ones, and
// stdlib's shader vs. channel `convert`). Each entry must only ever show,
// filter on and deep-link to its OWN nodedefs, never the union of every
// nodedef sharing its name.
import { test, expect } from './lib/test-base.mjs';

// No 3D previews: these checks are about which signatures an entry owns,
// and skipping the WASM/GL work keeps the spec quick.
async function openDocs(page, embedURL, hash) {
  await page.addInitScript(() => { try { localStorage.setItem('mtlx_show_previews', '0'); } catch (e) { /* best-effort */ } });
  await page.goto(embedURL + '/index.html' + hash);
  await page.getByLabel('Search nodes by name, port or description').waitFor();
}

// Node rows listed under the sidebar's lib > group folders (the tree in
// js/docs/sidebar.jsx: a lib row, then group rows, then node rows).
async function sidebarRows(page, lib, group) {
  return page.evaluate(([lib, group]) => {
    for (const libEl of document.querySelectorAll('.select-none')) {
      const head = libEl.firstElementChild;
      if (!head || head.textContent.trim() !== lib) continue;
      for (const d of libEl.querySelectorAll('div.cursor-pointer')) {
        if (d.textContent.trim() === group && d.nextElementSibling) {
          return Array.from(d.nextElementSibling.children).map((r) => r.textContent.trim());
        }
      }
    }
    return [];
  }, [lib, group]);
}

async function clickSidebarRow(page, lib, group, name) {
  const row = await page.evaluateHandle(([lib, group, name]) => {
    for (const libEl of document.querySelectorAll('.select-none')) {
      const head = libEl.firstElementChild;
      if (!head || head.textContent.trim() !== lib) continue;
      for (const d of libEl.querySelectorAll('div.cursor-pointer')) {
        if (d.textContent.trim() === group && d.nextElementSibling) {
          return Array.from(d.nextElementSibling.children).find((r) => r.textContent.trim() === name) || null;
        }
      }
    }
    return null;
  }, [lib, group, name]);
  const el = row.asElement();
  expect(el, `${lib}/${group}/${name} row`).not.toBeNull();
  await el.click();
}

const title = (page) => page.locator('h2').first();

async function signatureOptions(page) {
  const trigger = page.locator('[aria-label="Signature"]').first();
  if (!(await trigger.count())) return [];
  await trigger.click();
  const opts = await page.locator('[role="listbox"] [role="option"]').allTextContents();
  await page.keyboard.press('Escape');
  return opts.map((s) => s.replace(/default$/, '').trim()).sort();
}

test.describe('Node Specs: node names shared across libraries/nodegroups', () => {
  test('in:surfaceshader lists only stdlib compositing mix, which opens on its surfaceshader signature', async ({ page, embedURL }) => {
    await openDocs(page, embedURL, '#!docs');
    await page.getByLabel('Search nodes by name, port or description').fill('in:surfaceshader');
    await expect.poll(() => sidebarRows(page, 'stdlib', 'compositing')).toContain('mix');
    // pbrlib's mix only takes BSDF/EDF/VDF: stdlib's surfaceshader mix
    // must not drag it into the filtered tree.
    expect(await sidebarRows(page, 'pbrlib', 'pbr')).not.toContain('mix');
    await clickSidebarRow(page, 'stdlib', 'compositing', 'mix');
    await expect(title(page)).toHaveText(/mix\s*\(surfaceshader\)/);
  });

  test('each entry offers only its own signatures', async ({ page, embedURL }) => {
    await openDocs(page, embedURL, '#/pbrlib/pbr/mix');
    await expect(title(page)).toHaveText(/mix\s*\(BSDF\)/);
    expect(await signatureOptions(page)).toEqual(['BSDF', 'EDF', 'VDF']);

    await page.evaluate(() => { location.hash = '#/pbrlib/pbr/add'; });
    await expect(title(page)).toHaveText(/add\s*\(BSDF\)/);
    expect(await signatureOptions(page)).toEqual(['BSDF', 'EDF', 'VDF']);

    // stdlib's shader-group convert: every signature outputs surfaceshader,
    // none of the channel-group conversions.
    await page.evaluate(() => { location.hash = '#/stdlib/shader/convert'; });
    await expect(title(page)).toHaveText(/convert\s*\(surfaceshader\)/);
    const opts = await signatureOptions(page);
    expect(opts.length).toBeGreaterThan(1);
    for (const o of opts) expect(o).toMatch(/^surfaceshader\b/);
  });

  test('out: type filters match an entry by its own signatures', async ({ page, embedURL }) => {
    await openDocs(page, embedURL, '#!docs');
    await page.getByLabel('Search nodes by name, port or description').fill('out:color3');
    await expect.poll(() => sidebarRows(page, 'stdlib', 'math')).toContain('multiply');
    expect(await sidebarRows(page, 'stdlib', 'channel')).toContain('convert');
    // Neither pbrlib's closure multiply/add nor stdlib's shader convert
    // outputs color3.
    expect(await sidebarRows(page, 'pbrlib', 'pbr')).not.toContain('multiply');
    expect(await sidebarRows(page, 'pbrlib', 'pbr')).not.toContain('add');
    expect(await sidebarRows(page, 'stdlib', 'shader')).not.toContain('convert');

    // Switching between two entries of the same name re-selects the
    // signature the filter asks for instead of keeping the previous one.
    await page.getByLabel('Search nodes by name, port or description').fill('out:EDF');
    await expect.poll(() => sidebarRows(page, 'pbrlib', 'pbr')).toContain('multiply');
    await clickSidebarRow(page, 'pbrlib', 'pbr', 'multiply');
    await expect(title(page)).toHaveText(/multiply\s*\(EDF\)/);
  });

  test('a name-only deep link with a signature hint lands on the entry that owns it', async ({ page, embedURL }) => {
    // What a VS Code hover link over a BSDF <mix> opens.
    await openDocs(page, embedURL, '#/mix?sig=BSDF');
    await expect(title(page)).toHaveText(/mix\s*\(BSDF\)/);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/pbrlib/pbr/mix');

    // Same, arriving by hashchange from another entry of that name.
    await page.evaluate(() => { location.hash = '#/stdlib/math/multiply'; });
    await expect(title(page)).toHaveText(/multiply\s*\(float\)/);
    await page.evaluate(() => { location.hash = '#/multiply?sig=VDF'; });
    await expect(title(page)).toHaveText(/multiply\s*\(VDF\)/);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/pbrlib/pbr/multiply');
  });
});
