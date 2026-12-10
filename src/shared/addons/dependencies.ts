/**
 * KEY-590 (A4): pure add-on dependency rules (no Electron imports).
 *
 * Computes transitive requirements, transitive enabled dependents, atomic enable/disable plans,
 * and shared-part removal checks. Cycle-safe and rejects unknown add-on ids.
 */

import type { FeatureId } from '../features';
import { ADDONS, type AddonId } from './manifest';
import { UnknownAddonError } from './errors';

export interface AddonDependencyNode {
  readonly id: string;
  readonly requires: readonly string[];
  readonly defaultEnabled?: boolean;
  readonly featureId?: string;
}

export type AddonStateInput =
  | Partial<Record<string, boolean | { readonly enabled: boolean }>>
  | readonly { readonly id: string; readonly enabled: boolean }[]
  | undefined;

interface DependencyGraph {
  byId: Map<string, AddonDependencyNode>;
  reverse: Map<string, string[]>;
}

function buildGraph(manifest: readonly AddonDependencyNode[]): DependencyGraph {
  const byId = new Map<string, AddonDependencyNode>();
  const reverse = new Map<string, string[]>();

  for (const node of manifest) {
    byId.set(node.id, node);
    if (!reverse.has(node.id)) {
      reverse.set(node.id, []);
    }
  }

  for (const node of manifest) {
    for (const reqId of node.requires) {
      const list = reverse.get(reqId);
      if (list) {
        if (!list.includes(node.id)) {
          list.push(node.id);
        }
      } else {
        reverse.set(reqId, [node.id]);
      }
    }
  }

  return { byId, reverse };
}

const DEFAULT_GRAPH = buildGraph(ADDONS);

function getGraph(manifest?: readonly AddonDependencyNode[]): DependencyGraph {
  return manifest ? buildGraph(manifest) : DEFAULT_GRAPH;
}

function assertKnownNode(graph: DependencyGraph, id: unknown): AddonDependencyNode {
  if (typeof id !== 'string') {
    throw new UnknownAddonError(id);
  }
  const node = graph.byId.get(id);
  if (!node) {
    throw new UnknownAddonError(id);
  }
  return node;
}

function isNodeEnabled(node: AddonDependencyNode, state: AddonStateInput): boolean {
  if (Array.isArray(state)) {
    const found = state.find(item => item.id === node.id);
    if (found && typeof found.enabled === 'boolean') {
      return found.enabled;
    }
  } else if (state && typeof state === 'object') {
    const raw = (state as Record<string, unknown>)[node.id];
    if (typeof raw === 'boolean') {
      return raw;
    }
    if (raw && typeof raw === 'object' && typeof (raw as { enabled?: unknown }).enabled === 'boolean') {
      return (raw as { enabled: boolean }).enabled;
    }
  }
  return node.defaultEnabled ?? true;
}

/**
 * Returns the add-ons that `id` requires (transitively) which are currently turned off.
 * Ordered dependency-first (deepest prerequisite first), cycle-safe, rejects unknown ids.
 */
export function missingRequirements(id: AddonId, state: AddonStateInput): AddonId[];
export function missingRequirements<T extends AddonDependencyNode>(
  id: string,
  state: AddonStateInput,
  manifest: readonly T[]
): T['id'][];
export function missingRequirements(
  id: string,
  state: AddonStateInput,
  manifest?: readonly AddonDependencyNode[]
): string[] {
  const graph = getGraph(manifest);
  const root = assertKnownNode(graph, id);

  const visited = new Set<string>([root.id]);
  const missing: string[] = [];

  const visit = (node: AddonDependencyNode) => {
    for (const reqId of node.requires) {
      if (visited.has(reqId)) continue;
      const reqNode = graph.byId.get(reqId);
      if (!reqNode) continue;
      visited.add(reqId);
      visit(reqNode);
      if (!isNodeEnabled(reqNode, state)) {
        missing.push(reqNode.id);
      }
    }
  };

  visit(root);
  return missing;
}

/**
 * Returns the currently turned-on add-ons that require `id` (transitively).
 * Ordered outermost-dependent-first, cycle-safe, rejects unknown ids.
 */
export function enabledDependents(id: AddonId, state: AddonStateInput): AddonId[];
export function enabledDependents<T extends AddonDependencyNode>(
  id: string,
  state: AddonStateInput,
  manifest: readonly T[]
): T['id'][];
export function enabledDependents(
  id: string,
  state: AddonStateInput,
  manifest?: readonly AddonDependencyNode[]
): string[] {
  const graph = getGraph(manifest);
  const root = assertKnownNode(graph, id);

  const visited = new Set<string>([root.id]);
  const dependents: string[] = [];

  const visit = (nodeId: string) => {
    const direct = graph.reverse.get(nodeId) ?? [];
    for (const depId of direct) {
      if (visited.has(depId)) continue;
      const depNode = graph.byId.get(depId);
      if (!depNode) continue;
      visited.add(depId);
      visit(depId);
      if (isNodeEnabled(depNode, state)) {
        dependents.push(depNode.id);
      }
    }
  };

  visit(root.id);
  return dependents;
}

/**
 * Returns the atomic ordered set of add-ons to turn on together (`missingRequirements` + `id`).
 * Rejects unknown ids; cycle-safe.
 */
export function planEnable(id: AddonId, state: AddonStateInput): AddonId[];
export function planEnable<T extends AddonDependencyNode>(
  id: string,
  state: AddonStateInput,
  manifest: readonly T[]
): T['id'][];
export function planEnable(
  id: string,
  state: AddonStateInput,
  manifest?: readonly AddonDependencyNode[]
): string[] {
  const missing = manifest
    ? missingRequirements(id, state, manifest)
    : missingRequirements(id as AddonId, state);
  return [...missing, id];
}

/**
 * Returns the atomic ordered set of add-ons to turn off together (`enabledDependents` + `id`).
 * Rejects unknown ids; cycle-safe.
 */
export function planDisable(id: AddonId, state: AddonStateInput): AddonId[];
export function planDisable<T extends AddonDependencyNode>(
  id: string,
  state: AddonStateInput,
  manifest: readonly T[]
): T['id'][];
export function planDisable(
  id: string,
  state: AddonStateInput,
  manifest?: readonly AddonDependencyNode[]
): string[] {
  const dependents = manifest
    ? enabledDependents(id, state, manifest)
    : enabledDependents(id as AddonId, state);
  return [...dependents, id];
}

/**
 * Returns the currently turned-on add-ons that require any add-on backed by `featureId`.
 * Used by `FeatureService.remove(id)` to refuse removing a shared/needed part.
 */
export function enabledFeatureDependents(
  featureId: FeatureId,
  state: AddonStateInput,
  manifest: readonly AddonDependencyNode[] = ADDONS
): AddonId[] {
  if (typeof featureId !== 'string' || !featureId) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const node of manifest) {
    if (node.featureId !== featureId) continue;
    for (const depId of enabledDependents(node.id, state, manifest)) {
      if (!seen.has(depId)) {
        seen.add(depId);
        result.push(depId);
      }
    }
  }

  return result as AddonId[];
}
