import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areTemplatesEquivalent,
  buildMoleculeTemplate,
  matchSelectionToTemplates,
  parseMoleculeFormula,
} from './moleculeRules';

test('parseMoleculeFormula parses N2H4CO, parenthesized urea, choline, and chloride', () => {
  const urea = parseMoleculeFormula('N2H4CO');
  assert.equal(urea.totalAtoms, 8);
  assert.deepEqual(urea.elements, { N: 2, H: 4, C: 1, O: 1 });

  const ureaParen = parseMoleculeFormula('CO(NH2)2');
  assert.equal(ureaParen.totalAtoms, 8);
  assert.deepEqual(ureaParen.elements, { C: 1, O: 1, N: 2, H: 4 });

  const choline = parseMoleculeFormula('C5H14NO');
  assert.equal(choline.totalAtoms, 21);
  assert.deepEqual(choline.elements, { C: 5, H: 14, N: 1, O: 1 });

  const chloride = parseMoleculeFormula('Cl');
  assert.equal(chloride.totalAtoms, 1);
  assert.deepEqual(chloride.elements, { Cl: 1 });
});

test('buildMoleculeTemplate validates total atom count vs element counts sum', () => {
  const tpl = buildMoleculeTemplate(8, { N: 2, H: 4, C: 1, O: 1 }, 'Urea');
  assert.equal(tpl.name, 'Urea');
  assert.equal(tpl.totalAtoms, 8);

  assert.throws(
    () => buildMoleculeTemplate(9, { N: 2, H: 4, C: 1, O: 1 }),
    /does not match/,
  );
  assert.throws(() => buildMoleculeTemplate(0, {}), /positive integer/);

  const tplSame = buildMoleculeTemplate(8, { C: 1, H: 4, N: 2, O: 1 });
  assert.equal(areTemplatesEquivalent(tpl, tplSame), true);
});

test('matchSelectionToTemplates blocks mismatches and allows any configured molecule match', () => {
  const urea = buildMoleculeTemplate(8, { N: 2, H: 4, C: 1, O: 1 }, 'Urea');
  const chloride = buildMoleculeTemplate(1, { Cl: 1 }, 'Chloride');

  // Unrestricted when no rules configured
  const free = matchSelectionToTemplates([{ element: 'C' }], []);
  assert.equal(free.gated, false);
  assert.equal(free.allowed, true);

  // Incomplete urea selection is blocked with helpful feedback
  const partialUrea = matchSelectionToTemplates(
    [
      { element: 'C' },
      { element: 'O' },
      { element: 'N' },
      { element: 'H' },
      { element: 'H' },
    ],
    [urea],
  );
  assert.equal(partialUrea.gated, true);
  assert.equal(partialUrea.allowed, false);
  assert.ok(partialUrea.reason?.includes('5/8'));
  assert.ok(partialUrea.reason?.includes('missing 1 N'));

  // Exact urea match is allowed
  const exactUrea = matchSelectionToTemplates(
    [
      { element: 'C' },
      { element: 'O' },
      { element: 'N' },
      { element: 'N' },
      { element: 'H' },
      { element: 'H' },
      { element: 'H' },
      { element: 'H' },
    ],
    [urea],
  );
  assert.equal(exactUrea.allowed, true);
  assert.equal(exactUrea.matchedTemplate?.name, 'Urea');

  // Mixture: Urea + Chloride allows either 8-atom urea OR 1-atom Cl, blocks wrong single atom
  const clAtom = matchSelectionToTemplates([{ element: 'Cl' }], [urea, chloride]);
  assert.equal(clAtom.allowed, true);
  assert.equal(clAtom.matchedTemplate?.name, 'Chloride');

  const wrongSingle = matchSelectionToTemplates([{ element: 'H' }], [urea, chloride]);
  assert.equal(wrongSingle.allowed, false);
});
