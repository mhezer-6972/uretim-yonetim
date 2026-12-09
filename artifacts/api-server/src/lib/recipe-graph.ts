export interface RecipeComponentEdge {
  recipeId: string;
  childRecipeId: string | null;
}

/**
 * Check whether adding the proposed child edges to rootRecipeId makes that
 * recipe reachable from one of its own children. Existing edges belonging to
 * rootRecipeId are excluded because the caller is replacing that recipe's
 * component list.
 */
export function introducesRecipeCycle(
  rootRecipeId: string,
  existingEdges: RecipeComponentEdge[],
  proposedChildRecipeIds: string[],
): boolean {
  const childrenByRecipe = new Map<string, string[]>();

  for (const edge of existingEdges) {
    if (!edge.childRecipeId || edge.recipeId === rootRecipeId) continue;
    const children = childrenByRecipe.get(edge.recipeId) ?? [];
    children.push(edge.childRecipeId);
    childrenByRecipe.set(edge.recipeId, children);
  }

  childrenByRecipe.set(rootRecipeId, proposedChildRecipeIds);

  for (const start of proposedChildRecipeIds) {
    const pending = [start];
    const visited = new Set<string>();

    while (pending.length > 0) {
      const current = pending.pop()!;
      if (current === rootRecipeId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      pending.push(...(childrenByRecipe.get(current) ?? []));
    }
  }

  return false;
}