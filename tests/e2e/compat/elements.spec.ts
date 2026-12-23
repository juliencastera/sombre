import { CATALOG } from './catalog.ts';
import { difference, expect, expectDark, expectVisible, settle, shoot, test, turnOff } from './harness.ts';

/** The catalog of elements (see catalog.ts), each judged on what is painted. */

let group = 0;
for (const [title, cases] of Object.entries(CATALOG)) {
  const g = ++group;
  test.describe(title, () => {
    cases.forEach((entry, i) => {
      test(entry.name, async ({ open, openPlain, background }) => {
        test.fail(Boolean(entry.bug), entry.bug);
        const site = { ...entry, id: `el-${g}-${i}` };
        const [page, plain] = await Promise.all([open(site), openPlain(site)]);

        const wanted = entry.look ?? 'themed';
        if (wanted === 'kept') {
          expect(difference(await shoot(page), await shoot(plain)), 'pixels changed by Sombre').toBeLessThan(0.01);
        } else {
          if (wanted !== 'legible') await expectDark(page);
          if (wanted !== 'surface') await expectVisible(page);
        }

        await turnOff(page, background);
        await settle(page);
        // Animated cases never show the same frame twice.
        if (!entry.css?.includes('infinite')) {
          await expect
            .poll(async () => difference(await shoot(page), await shoot(plain)), {
              timeout: 3000,
              message: 'left after turning off',
            })
            .toBeLessThan(0.01);
        }
      });
    });
  });
}
