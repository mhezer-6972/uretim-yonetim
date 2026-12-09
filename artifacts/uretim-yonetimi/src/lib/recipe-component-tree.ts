import type { RecipeTreeComponent } from '@workspace/api-client-react';

export function getExpandableRecipeComponentIds(rows: RecipeTreeComponent[]): string[] {
  return rows.flatMap((row, index) =>
    row.kind === 'subassembly' && (rows[index + 1]?.depth ?? row.depth) > row.depth ? [row.id] : [],
  );
}

export function getVisibleRecipeComponents(
  rows: RecipeTreeComponent[],
  expandedIds: ReadonlySet<string>,
): RecipeTreeComponent[] {
  const visible: RecipeTreeComponent[] = [];
  let collapsedAtDepth: number | null = null;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    if (collapsedAtDepth !== null && row.depth > collapsedAtDepth) continue;
    collapsedAtDepth = null;
    visible.push(row);

    const hasChildren = row.kind === 'subassembly'
      && (rows[index + 1]?.depth ?? row.depth) > row.depth;
    if (hasChildren && !expandedIds.has(row.id)) collapsedAtDepth = row.depth;
  }

  return visible;
}
