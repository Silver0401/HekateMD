import { getBuiltinRecipe } from "./builtin-som";
import { isRecipe } from "./recipe";
import type { Recipe } from "./types";

const STORAGE_KEY = "recipes";

export async function listRecipes(): Promise<Recipe[]> {
  const value = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  return Array.isArray(value) ? value.filter(isRecipe) : [];
}

/** Recorridos grabados por el usuario o incluidos en EchoMD (Farmacias del Ahorro). */
export async function getRecipe(id: string): Promise<Recipe | null> {
  return getBuiltinRecipe(id) ?? (await listRecipes()).find((recipe) => recipe.id === id) ?? null;
}

export async function saveRecipe(recipe: Recipe): Promise<void> {
  if (!isRecipe(recipe)) throw new Error("El recorrido no es válido.");
  const recipes = await listRecipes();
  const next = recipes.filter((item) => item.id !== recipe.id).map((item) => recipe.isDefault && item.portal.origin === recipe.portal.origin && item.portal.path === recipe.portal.path ? { ...item, isDefault: false } : item);
  await chrome.storage.local.set({ [STORAGE_KEY]: [...next, recipe] });
}

export async function removeRecipe(id: string): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: (await listRecipes()).filter((recipe) => recipe.id !== id) });
}

export async function importRecipes(value: unknown): Promise<number> {
  if (!Array.isArray(value) || !value.every(isRecipe)) throw new Error("El JSON no contiene recorridos válidos.");
  const current = await listRecipes();
  const ids = new Set(value.map((recipe) => recipe.id));
  await chrome.storage.local.set({ [STORAGE_KEY]: [...current.filter((recipe) => !ids.has(recipe.id)), ...value] });
  return value.length;
}

export function recipeMatchesUrl(recipe: Recipe, url: URL): boolean {
  return recipe.portal.origin === url.origin && normalize(recipe.portal.path) === normalize(url.pathname);
}

export async function defaultRecipeForUrl(url: URL): Promise<Recipe | null> {
  const matches = (await listRecipes()).filter((recipe) => recipeMatchesUrl(recipe, url));
  return matches.find((recipe) => recipe.isDefault) ?? matches[0] ?? null;
}

const normalize = (path: string) => path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path || "/";
