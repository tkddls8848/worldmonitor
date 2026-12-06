import type {
  InfrastructureNode,
  DependencyEdge,
  CascadeResult,
  Pipeline,
  Port,
} from '@/types';
import { STRATEGIC_WATERWAYS } from '@/config/geo';
import {
  buildDependencyGraph as buildCascadeGraph,
  calculateCascade as calculateCascadeCore,
  getGraphStats as getCascadeGraphStats,
  getPipelineById as getPipelineByIdCore,
  getPortById as getPortByIdCore,
  type DependencyGraph as CascadeGraph,
} from '../../shared/analysis-infrastructure-cascade';

export interface DependencyGraph {
  nodes: Map<string, InfrastructureNode>;
  edges: DependencyEdge[];
  outgoing: Map<string, DependencyEdge[]>;
  incoming: Map<string, DependencyEdge[]>;
}

let cachedGraph: CascadeGraph | null = null;

export function clearGraphCache(): void {
  cachedGraph = null;
}

// The graph build + cascade scoring live in shared/analysis-infrastructure-cascade
// so the same computation can run server-side. This module owns only the client
// glue: the cached graph and the strategic waterways.
function resolveGraph(): CascadeGraph {
  if (cachedGraph) return cachedGraph;
  cachedGraph = buildCascadeGraph({ waterways: STRATEGIC_WATERWAYS });
  return cachedGraph;
}

export function buildDependencyGraph(): DependencyGraph {
  return resolveGraph();
}

export function calculateCascade(
  sourceId: string,
  disruptionLevel: number = 1.0
): CascadeResult | null {
  return calculateCascadeCore(resolveGraph(), sourceId, disruptionLevel);
}

export function getPipelineById(id: string): Pipeline | undefined {
  return getPipelineByIdCore(id);
}

export function getPortById(id: string): Port | undefined {
  return getPortByIdCore(id);
}

export function getGraphStats(): { nodes: number; edges: number; pipelines: number; ports: number; chokepoints: number; countries: number } {
  return getCascadeGraphStats(resolveGraph());
}
