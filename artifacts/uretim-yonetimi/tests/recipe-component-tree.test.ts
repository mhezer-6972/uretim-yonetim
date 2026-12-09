import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecipeTreeComponent } from '@workspace/api-client-react';
import { getExpandableRecipeComponentIds, getVisibleRecipeComponents } from '../src/lib/recipe-component-tree';

const makeRow = (
  id: string,
  depth: number,
  kind: RecipeTreeComponent['kind'],
): RecipeTreeComponent => ({
  id,
  depth,
  parentRecipeId: `recipe-${depth}`,
  parentRecipeCode: `TST-REC-${depth}`,
  parentProductName: `TEST Ürün ${depth}`,
  parentBaseQuantity: 1,
  kind,
  materialName: kind === 'material' ? `TEST Malzeme ${id}` : null,
  childRecipeId: kind === 'subassembly' ? `child-${id}` : null,
  childRecipeCode: kind === 'subassembly' ? `TST-REC-${id}` : null,
  childRecipeProductName: kind === 'subassembly' ? `TEST Yarı Mamul ${id}` : null,
  stockCardId: kind === 'material' ? `stock-${id}` : null,
  quantityPerParentBatch: 1,
  unit: 'ADET',
  wastePercent: 0,
  unitCost: 0,
});

const rows = [
  makeRow('assembly-a', 0, 'subassembly'),
  makeRow('material-a1', 1, 'material'),
  makeRow('assembly-a2', 1, 'subassembly'),
  makeRow('material-a2-1', 2, 'material'),
  makeRow('root-material', 0, 'material'),
  makeRow('assembly-b', 0, 'subassembly'),
  makeRow('material-b1', 1, 'material'),
];

test('expandable IDs include only subassemblies with following descendants', () => {
  assert.deepEqual(getExpandableRecipeComponentIds(rows), ['assembly-a', 'assembly-a2', 'assembly-b']);
  assert.deepEqual(getExpandableRecipeComponentIds([makeRow('empty-child', 0, 'subassembly')]), []);
});

test('collapsing a nested recipe hides only its descendants and keeps following siblings', () => {
  const visible = getVisibleRecipeComponents(rows, new Set(['assembly-a', 'assembly-b']));
  assert.deepEqual(visible.map((row) => row.id), [
    'assembly-a',
    'material-a1',
    'assembly-a2',
    'root-material',
    'assembly-b',
    'material-b1',
  ]);
});

test('collapsing a parent hides its nested rows but preserves root-level rows', () => {
  const visible = getVisibleRecipeComponents(rows, new Set(['assembly-b']));
  assert.deepEqual(visible.map((row) => row.id), [
    'assembly-a',
    'root-material',
    'assembly-b',
    'material-b1',
  ]);
});
