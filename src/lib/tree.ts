import type {
  PersonDTO,
  RelationshipDTO,
  TreeEdgePayload,
  TreeNodePayload,
  TreeResponseDTO,
} from "./types";
import { resolveBranchPath } from "./diff";
import { getPersonNameParts } from "./utils";

// Visual portrait & card dimensions (kept in sync with PersonNode & UnionNode)
// Photos/initials frames are intentionally big & prominent; the name label below
// expands dynamically to fit each person's surname (when set) and full name.
export const PORTRAIT_SIZE = 124;
export const ROOT_PORTRAIT_SIZE = 132;
export const PERSON_CARD_WIDTH = 152;
export const PERSON_CARD_HEIGHT = 176;
export const UNION_NODE_SIZE = 26;
const SPOUSE_GAP = 54;
const SIBLING_GAP = 48;
const GENERATION_ROW_GAP_Y = 82;

/**
 * Computes responsive card dimensions:
 * - Portrait stays BIG (124×124, or 132×132 for Gen 1 root ancestors):
 *     - MALE   -> big square portrait
 *     - FEMALE -> big circle portrait
 *     - OTHER / UNKNOWN -> big rounded portrait
 * - Total node width scales dynamically so the full name (and surname, if set)
 *   has generous horizontal breathing room underneath without clipping.
 */
export function getPersonCardDimensions(person: PersonDTO): {
  width: number;
  height: number;
  portraitSize: number;
} {
  const portraitSize = person.isRootAncestor ? ROOT_PORTRAIT_SIZE : PORTRAIT_SIZE;
  const { surname, givenName } = getPersonNameParts(person);
  const words = givenName.split(/\s+/).filter(Boolean);
  const longestWord = words.reduce((max, w) => Math.max(max, w.length), 0);

  // Estimate comfortable single-line width (~8.2px per serif char + padding)
  const estimatedSingleLine = Math.max(
    givenName.length * 8.2 + 28,
    longestWord * 9.5 + 32,
    surname.length * 8.5 + 28
  );
  const minWidth = portraitSize + 24;
  const maxWidth = 260;
  const width = Math.round(Math.min(maxWidth, Math.max(minWidth, estimatedSingleLine)));

  // Calculate whether the given name wraps onto 2 lines inside `width - 20`
  const innerWidth = Math.max(100, width - 20);
  const estimatedLines =
    givenName.length * 8.2 > innerWidth && words.length > 1
      ? Math.min(3, Math.ceil((givenName.length * 8.2) / innerWidth))
      : 1;
  const surnameBlockH = surname ? 16 : 0;
  const nameBlockH = 8 + surnameBlockH + estimatedLines * 20 + 12;
  const height = Math.round(portraitSize + 8 + nameBlockH);

  return { width, height, portraitSize };
}

interface FamilyUnit {
  id: string;
  primaryIds: string[]; // 1 person or 2 spouses
  childUnitIds: string[];
  generation: number;
  isRootUnit: boolean;
  marriageYear: number | null;
  width: number;
  xCenter: number;
}

/**
 * Computes generation numbers strictly anchored to the root ancestors
 * (Lachamaiah + Shivamma = Generation 1). Spouses married into Generation N
 * stay in Generation N.
 */
export function computeGenerations(
  people: PersonDTO[],
  relationships: RelationshipDTO[]
): Map<string, number> {
  const generations = new Map<string, number>();
  const childrenOf = new Map<string, string[]>();
  const parentsOf = new Map<string, string[]>();
  const spousesOf = new Map<string, string[]>();
  const siblingsOf = new Map<string, string[]>();

  for (const r of relationships) {
    if (r.type === "PARENT_CHILD") {
      (childrenOf.get(r.fromPersonId) ?? childrenOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push(
        r.toPersonId
      );
      (parentsOf.get(r.toPersonId) ?? parentsOf.set(r.toPersonId, []).get(r.toPersonId)!).push(
        r.fromPersonId
      );
    } else if (r.type === "SPOUSE") {
      (spousesOf.get(r.fromPersonId) ?? spousesOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push(
        r.toPersonId
      );
      (spousesOf.get(r.toPersonId) ?? spousesOf.set(r.toPersonId, []).get(r.toPersonId)!).push(
        r.fromPersonId
      );
    } else if (r.type === "SIBLING") {
      (siblingsOf.get(r.fromPersonId) ?? siblingsOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push(
        r.toPersonId
      );
      (siblingsOf.get(r.toPersonId) ?? siblingsOf.set(r.toPersonId, []).get(r.toPersonId)!).push(
        r.fromPersonId
      );
    }
  }

  const queue: Array<{ id: string; gen: number }> = [];
  for (const p of people) {
    if (p.isRootAncestor) {
      generations.set(p.id, 1);
      queue.push({ id: p.id, gen: 1 });
    } else if (p.generationOverride != null) {
      generations.set(p.id, p.generationOverride);
      queue.push({ id: p.id, gen: p.generationOverride });
    }
  }

  // Fallback if somehow no root flagged
  if (queue.length === 0 && people.length > 0) {
    const roots = people.filter((p) => (parentsOf.get(p.id)?.length ?? 0) === 0);
    const seed = roots.length > 0 ? roots : [people[0]];
    for (const p of seed) {
      generations.set(p.id, 1);
      queue.push({ id: p.id, gen: 1 });
    }
  }

  // Propagate downward to children, sideways to spouses/siblings, upward to parents
  let head = 0;
  while (head < queue.length) {
    const { id, gen } = queue[head++];
    for (const sp of spousesOf.get(id) ?? []) {
      if (!generations.has(sp)) {
        generations.set(sp, gen);
        queue.push({ id: sp, gen });
      }
    }
    for (const sib of siblingsOf.get(id) ?? []) {
      if (!generations.has(sib)) {
        generations.set(sib, gen);
        queue.push({ id: sib, gen });
      }
    }
    for (const child of childrenOf.get(id) ?? []) {
      const existing = generations.get(child);
      const nextGen = gen + 1;
      if (existing === undefined || existing < nextGen) {
        generations.set(child, nextGen);
        queue.push({ id: child, gen: nextGen });
      }
    }
    for (const parent of parentsOf.get(id) ?? []) {
      if (!generations.has(parent)) {
        const parentGen = Math.max(1, gen - 1);
        generations.set(parent, parentGen);
        queue.push({ id: parent, gen: parentGen });
      }
    }
  }

  // Any disconnected members default to Generation 2 (below roots)
  for (const p of people) {
    if (!generations.has(p.id)) {
      generations.set(p.id, 2);
    }
  }

  return generations;
}

export function buildTreeResponse(
  people: PersonDTO[],
  relationships: RelationshipDTO[]
): TreeResponseDTO {
  const personMap = new Map(people.map((p) => [p.id, p]));
  const sizeMap = new Map(people.map((p) => [p.id, getPersonCardDimensions(p)]));
  const getSize = (id: string) =>
    sizeMap.get(id) ?? {
      width: PERSON_CARD_WIDTH,
      height: PERSON_CARD_HEIGHT,
      portraitSize: PORTRAIT_SIZE,
    };
  const generations = computeGenerations(people, relationships);

  const enrichedPeople: PersonDTO[] = people.map((p) => ({
    ...p,
    generation: generations.get(p.id) ?? 2,
  }));

  const rootPeople = people
    .filter((p) => p.isRootAncestor)
    .sort((a, b) => (a.rootOrder ?? 99) - (b.rootOrder ?? 99));

  const childrenOf = new Map<string, string[]>();
  const parentsOf = new Map<string, string[]>();
  const spousesOf = new Map<string, Array<{ id: string; rel: RelationshipDTO }>>();

  for (const r of relationships) {
    if (r.type === "PARENT_CHILD") {
      (childrenOf.get(r.fromPersonId) ?? childrenOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push(
        r.toPersonId
      );
      (parentsOf.get(r.toPersonId) ?? parentsOf.set(r.toPersonId, []).get(r.toPersonId)!).push(
        r.fromPersonId
      );
    } else if (r.type === "SPOUSE") {
      (spousesOf.get(r.fromPersonId) ?? spousesOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push({
        id: r.toPersonId,
        rel: r,
      });
      (spousesOf.get(r.toPersonId) ?? spousesOf.set(r.toPersonId, []).get(r.toPersonId)!).push({
        id: r.fromPersonId,
        rel: r,
      });
    }
  }

  // Group people into display FamilyUnits (single or married couple)
  const units = new Map<string, FamilyUnit>();
  const personToUnit = new Map<string, string>();
  const placedChild = new Set<string>();

  const personOrder = new Map(people.map((p, idx) => [p.id, idx]));

  const normalizeName = (p?: PersonDTO) =>
    (p?.displayName || p?.firstName || "").trim().toLowerCase().replace(/\s+/g, " ");

  const getFixedSiblingPriority = (a?: PersonDTO, b?: PersonDTO): number => {
    if (!a || !b) return 0;
    if (a.birthYear != null && b.birthYear != null && a.birthYear !== b.birthYear) {
      return 0;
    }
    const na = normalizeName(a);
    const nb = normalizeName(b);
    const isSrujan = (p: PersonDTO, n: string) => p.id === "gen5-srujan-raj" || n === "srujan raj";
    const isPruthvi = (p: PersonDTO, n: string) => p.id === "gen5-pruthvi-raj" || n === "pruthvi raj";
    if (isSrujan(a, na) && isPruthvi(b, nb)) return -1;
    if (isPruthvi(a, na) && isSrujan(b, nb)) return 1;
    const isMoon = (p: PersonDTO, n: string) => p.id === "gen5-moon" || n === "moon";
    const isGarden = (p: PersonDTO, n: string) => p.id === "gen5-garden" || n === "garden";
    if (isMoon(a, na) && isGarden(b, nb)) return -1;
    if (isGarden(a, na) && isMoon(b, nb)) return 1;
    return 0;
  };

  const sortIds = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const pa = personMap.get(a);
      const pb = personMap.get(b);
      if ((pa?.isRootAncestor ?? false) !== (pb?.isRootAncestor ?? false)) {
        return pa?.isRootAncestor ? -1 : 1;
      }
      const fixedOrder = getFixedSiblingPriority(pa, pb);
      if (fixedOrder !== 0) {
        return fixedOrder;
      }
      if ((pa?.rootOrder ?? 999) !== (pb?.rootOrder ?? 999)) {
        return (pa?.rootOrder ?? 999) - (pb?.rootOrder ?? 999);
      }
      if ((pa?.birthYear ?? 9999) !== (pb?.birthYear ?? 9999)) {
        return (pa?.birthYear ?? 9999) - (pb?.birthYear ?? 9999);
      }
      return (personOrder.get(a) ?? 9999) - (personOrder.get(b) ?? 9999);
    });

  const makeUnitForPerson = (personId: string): FamilyUnit => {
    const existingId = personToUnit.get(personId);
    if (existingId) return units.get(existingId)!;

    const p = personMap.get(personId)!;
    const spouseLinks = (spousesOf.get(personId) ?? []).filter((s) => !personToUnit.has(s.id));
    // Prefer root spouse pair or first unplaced spouse
    const chosenSpouse =
      spouseLinks.find((s) => personMap.get(s.id)?.isRootAncestor) ?? spouseLinks[0];

    const primaryIds = chosenSpouse
      ? sortIds([personId, chosenSpouse.id])
      : [personId];

    const unitId = `unit-${primaryIds.join("__")}`;
    const gen = Math.min(...primaryIds.map((id) => generations.get(id) ?? 2));
    const isRootUnit = primaryIds.some((id) => personMap.get(id)?.isRootAncestor);

    const unitOwnWidth =
      primaryIds.length === 2
        ? getSize(primaryIds[0]).width + SPOUSE_GAP + getSize(primaryIds[1]).width
        : getSize(primaryIds[0]).width;

    const unit: FamilyUnit = {
      id: unitId,
      primaryIds,
      childUnitIds: [],
      generation: isRootUnit ? 1 : gen,
      isRootUnit,
      marriageYear: chosenSpouse?.rel.marriageYear ?? null,
      width: unitOwnWidth,
      xCenter: 0,
    };

    units.set(unitId, unit);
    for (const pid of primaryIds) {
      personToUnit.set(pid, unitId);
    }

    // Collect children belonging to either primary member
    const childIdSet = new Set<string>();
    for (const pid of primaryIds) {
      for (const cid of childrenOf.get(pid) ?? []) {
        if (!primaryIds.includes(cid) && personMap.has(cid)) {
          childIdSet.add(cid);
        }
      }
    }

    const sortedChildren = sortIds(Array.from(childIdSet));
    for (const cid of sortedChildren) {
      if (placedChild.has(cid)) continue;
      // Avoid cycles if data had anomalies
      if (personToUnit.has(cid)) continue;
      placedChild.add(cid);
      const childUnit = makeUnitForPerson(cid);
      if (childUnit.id !== unit.id && !unit.childUnitIds.includes(childUnit.id)) {
        unit.childUnitIds.push(childUnit.id);
      }
    }

    return unit;
  };

  // Separate units into:
  //   1. Main Mekala tree units (reachable downward from root ancestors)
  //   2. Extended family units (e.g. wives' parents, siblings, in-law branches)
  const topUnitIds: string[] = [];
  for (const r of rootPeople) {
    if (!personToUnit.has(r.id)) {
      topUnitIds.push(makeUnitForPerson(r.id).id);
    }
  }

  // Track which units belong to the primary Mekala tree
  const mainUnitIdSet = new Set<string>();
  const collectUnitTree = (unitId: string) => {
    if (mainUnitIdSet.has(unitId)) return;
    mainUnitIdSet.add(unitId);
    const u = units.get(unitId);
    if (!u) return;
    for (const cid of u.childUnitIds) collectUnitTree(cid);
  };
  for (const tid of topUnitIds) collectUnitTree(tid);

  // Build adjacency among people for discovering extended family clusters
  const siblingsOf = new Map<string, string[]>();
  for (const r of relationships) {
    if (r.type === "SIBLING") {
      (siblingsOf.get(r.fromPersonId) ?? siblingsOf.set(r.fromPersonId, []).get(r.fromPersonId)!).push(
        r.toPersonId
      );
      (siblingsOf.get(r.toPersonId) ?? siblingsOf.set(r.toPersonId, []).get(r.toPersonId)!).push(
        r.fromPersonId
      );
    }
  }

  // Create FamilyUnits for every remaining (extended / in-law) person
  // preferring top-most ancestors first so each extended family forms a clean top-down subtree.
  const remainingByGen = sortIds(people.map((p) => p.id)).sort(
    (a, b) => (generations.get(a) ?? 2) - (generations.get(b) ?? 2)
  );
  const extendedUnitIds: string[] = [];
  for (const pid of remainingByGen) {
    if (!personToUnit.has(pid)) {
      const unit = makeUnitForPerson(pid);
      extendedUnitIds.push(unit.id);
    }
  }

  // Group extended (non-main) units into connected clusters
  const extUnitIdSet = new Set<string>(
    Array.from(units.keys()).filter((id) => !mainUnitIdSet.has(id))
  );
  const unitNeighbors = new Map<string, Set<string>>();
  const addUnitNeighbor = (uA: string, uB: string) => {
    if (uA === uB) return;
    (unitNeighbors.get(uA) ?? unitNeighbors.set(uA, new Set()).get(uA)!).add(uB);
    (unitNeighbors.get(uB) ?? unitNeighbors.set(uB, new Set()).get(uB)!).add(uA);
  };
  for (const r of relationships) {
    const uA = personToUnit.get(r.fromPersonId);
    const uB = personToUnit.get(r.toPersonId);
    if (uA && uB) addUnitNeighbor(uA, uB);
  }
  // Ensure every parent -> child edge between extended units is recorded
  for (const uId of extUnitIdSet) {
    const u = units.get(uId)!;
    for (const cid of u.childUnitIds) {
      addUnitNeighbor(uId, cid);
    }
  }

  interface ExtendedCluster {
    unitIds: string[];
    topUnitIds: string[];
    anchorPersonId: string | null;
    anchorUnitId: string | null;
    preferRight: boolean;
  }

  const visitedExt = new Set<string>();
  const clusters: ExtendedCluster[] = [];
  for (const seedUnitId of extendedUnitIds) {
    if (!extUnitIdSet.has(seedUnitId) || visitedExt.has(seedUnitId)) continue;
    const compSet = new Set<string>();
    const q = [seedUnitId];
    visitedExt.add(seedUnitId);
    while (q.length > 0) {
      const cur = q.shift()!;
      compSet.add(cur);
      for (const nxt of unitNeighbors.get(cur) ?? []) {
        if (extUnitIdSet.has(nxt) && !visitedExt.has(nxt)) {
          visitedExt.add(nxt);
          q.push(nxt);
        }
      }
    }

    const compIds = Array.from(compSet);
    const childTargets = new Set<string>();
    for (const uid of compIds) {
      for (const cid of units.get(uid)!.childUnitIds) {
        if (compSet.has(cid)) childTargets.add(cid);
      }
    }
    const compTopIds = compIds
      .filter((uid) => !childTargets.has(uid))
      .sort((a, b) => units.get(a)!.generation - units.get(b)!.generation);

    // Find anchor person inside the primary Mekala tree (e.g., the wife whose parents/siblings were added)
    let anchorPersonId: string | null = null;
    let anchorUnitId: string | null = null;
    for (const r of relationships) {
      const uFrom = personToUnit.get(r.fromPersonId);
      const uTo = personToUnit.get(r.toPersonId);
      if (uFrom && uTo) {
        if (compSet.has(uFrom) && mainUnitIdSet.has(uTo)) {
          anchorPersonId = r.toPersonId;
          anchorUnitId = uTo;
          break;
        }
        if (compSet.has(uTo) && mainUnitIdSet.has(uFrom)) {
          anchorPersonId = r.fromPersonId;
          anchorUnitId = uFrom;
          break;
        }
      }
    }

    // Prefer placing a wife's family to the RIGHT if she is on the right side of her couple
    let preferRight = true;
    if (anchorPersonId && anchorUnitId) {
      const au = units.get(anchorUnitId)!;
      if (au.primaryIds.length === 2 && au.primaryIds[0] === anchorPersonId) {
        preferRight = false;
      }
    }

    clusters.push({
      unitIds: compIds,
      topUnitIds: compTopIds.length > 0 ? compTopIds : [compIds[0]],
      anchorPersonId,
      anchorUnitId,
      preferRight,
    });
  }

  const computeWidth = (unitId: string): number => {
    const unit = units.get(unitId)!;
    const ownWidth =
      unit.primaryIds.length === 2
        ? getSize(unit.primaryIds[0]).width + SPOUSE_GAP + getSize(unit.primaryIds[1]).width
        : getSize(unit.primaryIds[0]).width;
    if (unit.childUnitIds.length === 0) {
      unit.width = ownWidth;
      return ownWidth;
    }
    let childrenTotal = 0;
    unit.childUnitIds.forEach((cid, idx) => {
      childrenTotal += computeWidth(cid);
      if (idx > 0) childrenTotal += SIBLING_GAP;
    });
    unit.width = Math.max(ownWidth, childrenTotal);
    return unit.width;
  };

  const assignPositions = (unitId: string, centerX: number, depthGen: number) => {
    const unit = units.get(unitId)!;
    unit.xCenter = centerX;
    unit.generation = unit.isRootUnit ? 1 : Math.max(unit.generation, depthGen);

    if (unit.childUnitIds.length > 0) {
      const childrenTotal =
        unit.childUnitIds.reduce((sum, cid) => sum + units.get(cid)!.width, 0) +
        SIBLING_GAP * (unit.childUnitIds.length - 1);
      let cursor = centerX - childrenTotal / 2;
      for (const cid of unit.childUnitIds) {
        const cUnit = units.get(cid)!;
        assignPositions(cid, cursor + cUnit.width / 2, unit.generation + 1);
        cursor += cUnit.width + SIBLING_GAP;
      }
    }
  };

  for (const tid of topUnitIds) {
    computeWidth(tid);
  }
  for (const cluster of clusters) {
    for (const tid of cluster.topUnitIds) {
      computeWidth(tid);
    }
  }

  // Center root ancestors strictly around x = 0, y = 0
  const totalRootWidth =
    topUnitIds.reduce((s, id) => s + units.get(id)!.width, 0) +
    Math.max(0, topUnitIds.length - 1) * SIBLING_GAP * 1.5;
  let rootCursor = -totalRootWidth / 2;

  for (const tid of topUnitIds) {
    const u = units.get(tid)!;
    assignPositions(tid, rootCursor + u.width / 2, 1);
    rootCursor += u.width + SIBLING_GAP * 1.5;
  }

  // Track horizontal intervals occupied per generation row for overlap-free cluster placement
  const EXT_CLUSTER_GAP = 96;
  const rowIntervals = new Map<number, Array<{ minX: number; maxX: number }>>();
  const recordUnitBox = (unit: FamilyUnit) => {
    const ownW =
      unit.primaryIds.length === 2
        ? getSize(unit.primaryIds[0]).width + SPOUSE_GAP + getSize(unit.primaryIds[1]).width
        : getSize(unit.primaryIds[0]).width;
    const list = rowIntervals.get(unit.generation) ?? [];
    list.push({
      minX: unit.xCenter - ownW / 2 - EXT_CLUSTER_GAP / 2,
      maxX: unit.xCenter + ownW / 2 + EXT_CLUSTER_GAP / 2,
    });
    rowIntervals.set(unit.generation, list);
  };
  for (const uid of mainUnitIdSet) {
    recordUnitBox(units.get(uid)!);
  }

  // Compute each generation's global horizontal bounds across already-placed units
  const clusterOverlapsAtOffset = (
    clusterUnits: FamilyUnit[],
    dx: number
  ): boolean => {
    for (const u of clusterUnits) {
      const ownW =
        u.primaryIds.length === 2
          ? getSize(u.primaryIds[0]).width + SPOUSE_GAP + getSize(u.primaryIds[1]).width
          : getSize(u.primaryIds[0]).width;
      const minX = u.xCenter + dx - ownW / 2;
      const maxX = u.xCenter + dx + ownW / 2;
      const existing = rowIntervals.get(u.generation) ?? [];
      for (const box of existing) {
        if (maxX > box.minX && minX < box.maxX) return true;
      }
    }
    return false;
  };

  // Place each extended (wife's / in-law) family cluster as close as possible to its anchor
  // at matching generations, sliding outward cleanly if another branch occupies that row.
  const clusterOrder = [...clusters].sort((a, b) => {
    const ax = a.anchorUnitId ? units.get(a.anchorUnitId)!.xCenter : 0;
    const bx = b.anchorUnitId ? units.get(b.anchorUnitId)!.xCenter : 0;
    return Math.abs(bx) - Math.abs(ax);
  });

  for (const cluster of clusterOrder) {
    const totalClusterW =
      cluster.topUnitIds.reduce((s, id) => s + units.get(id)!.width, 0) +
      Math.max(0, cluster.topUnitIds.length - 1) * SIBLING_GAP;
    let cursor = -totalClusterW / 2;
    for (const tid of cluster.topUnitIds) {
      const u = units.get(tid)!;
      assignPositions(tid, cursor + u.width / 2, u.generation);
      cursor += u.width + SIBLING_GAP;
    }

    const compUnits = cluster.unitIds.map((id) => units.get(id)!);
    // Find row extremes to anchor right beside the nearest non-overlapping edge of that generation
    let targetDx = 0;
    const anchorX = cluster.anchorUnitId ? units.get(cluster.anchorUnitId)!.xCenter : 0;
    const startDx = anchorX + (cluster.preferRight ? totalClusterW / 2 + 180 : -(totalClusterW / 2 + 180));

    let found = false;
    const step = 120;
    const maxSteps = 200;
    for (let s = 0; s <= maxSteps; s++) {
      const candidateRight = startDx + (cluster.preferRight ? s * step : -s * step);
      if (!clusterOverlapsAtOffset(compUnits, candidateRight)) {
        targetDx = candidateRight;
        found = true;
        break;
      }
      if (s > 0) {
        const candidateAlt = startDx + (cluster.preferRight ? -s * step : s * step);
        if (!clusterOverlapsAtOffset(compUnits, candidateAlt)) {
          targetDx = candidateAlt;
          found = true;
          break;
        }
      }
    }

    if (!found) {
      let maxRight = 0;
      for (const list of rowIntervals.values()) {
        for (const box of list) maxRight = Math.max(maxRight, box.maxX);
      }
      targetDx = maxRight + totalClusterW / 2 + EXT_CLUSTER_GAP;
    }

    for (const u of compUnits) {
      u.xCenter += targetDx;
      recordUnitBox(u);
    }
  }

  // Compute per-generation row top Y and portrait center Y so BIG square & circle
  // portraits in the same generation align seamlessly side-by-side through their centers.
  const genMaxHeight = new Map<number, number>();
  const genPortraitSize = new Map<number, number>();
  let maxGeneration = 1;
  for (const unit of units.values()) {
    maxGeneration = Math.max(maxGeneration, unit.generation);
    const unitMaxH = Math.max(...unit.primaryIds.map((pid) => getSize(pid).height));
    const unitPortrait = Math.max(...unit.primaryIds.map((pid) => getSize(pid).portraitSize));
    const prevH = genMaxHeight.get(unit.generation) ?? PERSON_CARD_HEIGHT;
    const prevP = genPortraitSize.get(unit.generation) ?? PORTRAIT_SIZE;
    genMaxHeight.set(unit.generation, Math.max(prevH, unitMaxH));
    genPortraitSize.set(unit.generation, Math.max(prevP, unitPortrait));
  }

  const genTopY = new Map<number, number>();
  let runningTop = 0;
  for (let g = 1; g <= maxGeneration; g++) {
    genTopY.set(g, runningTop);
    const h = genMaxHeight.get(g) ?? PERSON_CARD_HEIGHT;
    runningTop += h + GENERATION_ROW_GAP_Y;
  }

  // Build React Flow nodes & edges
  const nodes: TreeNodePayload[] = [];
  const edges: TreeEdgePayload[] = [];
  const createdEdges = new Set<string>();

  for (const unit of units.values()) {
    const rowTopY = genTopY.get(unit.generation) ?? 0;
    const rowPortraitSize = genPortraitSize.get(unit.generation) ?? PORTRAIT_SIZE;

    if (unit.primaryIds.length === 2) {
      const [leftId, rightId] = unit.primaryIds;
      const leftSize = getSize(leftId);
      const rightSize = getSize(rightId);
      const coupleWidth = leftSize.width + SPOUSE_GAP + rightSize.width;
      const leftX = unit.xCenter - coupleWidth / 2;
      const rightX = leftX + leftSize.width + SPOUSE_GAP;
      const unionCenterX = leftX + leftSize.width + SPOUSE_GAP / 2;
      const portraitCenterY = rowTopY + rowPortraitSize / 2;

      for (const [idx, pid] of [leftId, rightId].entries()) {
        const p = personMap.get(pid)!;
        const size = idx === 0 ? leftSize : rightSize;
        nodes.push({
          id: pid,
          type: "personNode",
          position: {
            x: idx === 0 ? leftX : rightX,
            y: rowTopY + (rowPortraitSize - size.portraitSize) / 2,
          },
          data: {
            kind: "person",
            person: { ...p, generation: unit.generation },
            generation: unit.generation,
            branchPath: resolveBranchPath(pid, people, relationships),
            parentCount: parentsOf.get(pid)?.length ?? 0,
            spouseCount: spousesOf.get(pid)?.length ?? 0,
            childCount: childrenOf.get(pid)?.length ?? 0,
            cardWidth: size.width,
            cardHeight: size.height,
            portraitSize: size.portraitSize,
          },
        });
      }

      const unionId = `union-${unit.id}`;
      nodes.push({
        id: unionId,
        type: "unionNode",
        position: {
          x: unionCenterX - UNION_NODE_SIZE / 2,
          y: portraitCenterY - UNION_NODE_SIZE / 2,
        },
        data: {
          kind: "union",
          label: unit.isRootUnit ? "Root Union" : "Union",
          marriageYear: unit.marriageYear,
          generation: unit.generation,
          isRootUnion: unit.isRootUnit,
        },
      });

      const spouseEdgeStyle = unit.isRootUnit
        ? { stroke: "#B8903D", strokeWidth: 2.5 }
        : { stroke: "#B8903D", strokeWidth: 2 };

      edges.push({
        id: `edge-${leftId}-${unionId}`,
        source: leftId,
        target: unionId,
        sourceHandle: "right",
        targetHandle: "left",
        type: "straight",
        style: spouseEdgeStyle,
        data: { relationshipType: "UNION_LINK" },
      });
      edges.push({
        id: `edge-${unionId}-${rightId}`,
        source: unionId,
        target: rightId,
        sourceHandle: "right",
        targetHandle: "left",
        type: "straight",
        style: spouseEdgeStyle,
        data: { relationshipType: "UNION_LINK" },
      });
      createdEdges.add(`${leftId}::${rightId}`);
      createdEdges.add(`${rightId}::${leftId}`);

      for (const childUnitId of unit.childUnitIds) {
        const cUnit = units.get(childUnitId)!;
        const primaryChildId = cUnit.primaryIds.find((cid) =>
          (parentsOf.get(cid) ?? []).some((pid) => unit.primaryIds.includes(pid))
        ) ?? cUnit.primaryIds[0];

        const isExtEdge = !mainUnitIdSet.has(unit.id) || !mainUnitIdSet.has(childUnitId);
        edges.push({
          id: `edge-${unionId}-to-${primaryChildId}`,
          source: unionId,
          target: primaryChildId,
          sourceHandle: "bottom",
          targetHandle: "top",
          type: "smoothstep",
          style: isExtEdge
            ? { stroke: "#9A4E6C", strokeWidth: 2, strokeDasharray: "6 4" }
            : { stroke: "#284B3F", strokeWidth: 2 },
          data: { relationshipType: "UNION_CHILD" },
        });
        createdEdges.add(`PC::${leftId}::${primaryChildId}`);
        createdEdges.add(`PC::${rightId}::${primaryChildId}`);
      }
    } else {
      const pid = unit.primaryIds[0];
      const p = personMap.get(pid)!;
      const size = getSize(pid);
      nodes.push({
        id: pid,
        type: "personNode",
        position: {
          x: unit.xCenter - size.width / 2,
          y: rowTopY + (rowPortraitSize - size.portraitSize) / 2,
        },
        data: {
          kind: "person",
          person: { ...p, generation: unit.generation },
          generation: unit.generation,
          branchPath: resolveBranchPath(pid, people, relationships),
          parentCount: parentsOf.get(pid)?.length ?? 0,
          spouseCount: spousesOf.get(pid)?.length ?? 0,
          childCount: childrenOf.get(pid)?.length ?? 0,
          cardWidth: size.width,
          cardHeight: size.height,
          portraitSize: size.portraitSize,
        },
      });

      for (const childUnitId of unit.childUnitIds) {
        const cUnit = units.get(childUnitId)!;
        const primaryChildId = cUnit.primaryIds.find((cid) =>
          (parentsOf.get(cid) ?? []).includes(pid)
        ) ?? cUnit.primaryIds[0];

        const isExtEdge = !mainUnitIdSet.has(unit.id) || !mainUnitIdSet.has(childUnitId);
        edges.push({
          id: `edge-${pid}-to-${primaryChildId}`,
          source: pid,
          target: primaryChildId,
          sourceHandle: "bottom",
          targetHandle: "top",
          type: "smoothstep",
          style: isExtEdge
            ? { stroke: "#9A4E6C", strokeWidth: 2, strokeDasharray: "6 4" }
            : { stroke: "#284B3F", strokeWidth: 2 },
          data: { relationshipType: "PARENT_CHILD" },
        });
        createdEdges.add(`PC::${pid}::${primaryChildId}`);
      }
    }
  }

  // Render cross-family PARENT_CHILD links (e.g., extended wife's parents -> wife already placed
  // inside her husband's Mekala couple unit!), plus additional spouse & sibling links.
  const renderedExtendedChild = new Set<string>();
  for (const rel of relationships) {
    if (rel.type === "PARENT_CHILD") {
      if (createdEdges.has(`PC::${rel.fromPersonId}::${rel.toPersonId}`)) continue;
      if (!personMap.has(rel.fromPersonId) || !personMap.has(rel.toPersonId)) continue;
      const parentUnitId = personToUnit.get(rel.fromPersonId);
      const childUnitId = personToUnit.get(rel.toPersonId);
      if (!parentUnitId || !childUnitId || parentUnitId === childUnitId) continue;
      // Only draw cross-branch links connecting an extended/in-law unit to an already-placed person
      if (mainUnitIdSet.has(parentUnitId) && mainUnitIdSet.has(childUnitId)) continue;
      const dedupeKey = `${parentUnitId}->${rel.toPersonId}`;
      if (renderedExtendedChild.has(dedupeKey)) continue;
      renderedExtendedChild.add(dedupeKey);

      const parentUnit = units.get(parentUnitId)!;
      const sourceId =
        parentUnit.primaryIds.length === 2 ? `union-${parentUnit.id}` : rel.fromPersonId;
      edges.push({
        id: `rel-ext-${rel.id}`,
        source: sourceId,
        target: rel.toPersonId,
        sourceHandle: "bottom",
        targetHandle: "top",
        type: "smoothstep",
        style: { stroke: "#9A4E6C", strokeWidth: 2, strokeDasharray: "6 4" },
        data: { relationshipId: rel.id, relationshipType: "PARENT_CHILD" },
      });
    } else if (rel.type === "SPOUSE") {
      if (createdEdges.has(`${rel.fromPersonId}::${rel.toPersonId}`)) continue;
      if (!personMap.has(rel.fromPersonId) || !personMap.has(rel.toPersonId)) continue;
      edges.push({
        id: `rel-${rel.id}`,
        source: rel.fromPersonId,
        target: rel.toPersonId,
        sourceHandle: "right",
        targetHandle: "left",
        type: "smoothstep",
        style: { stroke: "#B8903D", strokeWidth: 1.5, strokeDasharray: "5 4" },
        data: { relationshipId: rel.id, relationshipType: "SPOUSE" },
      });
    } else if (rel.type === "SIBLING") {
      if (!personMap.has(rel.fromPersonId) || !personMap.has(rel.toPersonId)) continue;
      edges.push({
        id: `rel-${rel.id}`,
        source: rel.fromPersonId,
        target: rel.toPersonId,
        sourceHandle: "bottom",
        targetHandle: "bottom",
        type: "smoothstep",
        style: { stroke: "#9A4E6C", strokeWidth: 1.5, strokeDasharray: "4 4" },
        data: { relationshipId: rel.id, relationshipType: "SIBLING" },
      });
    }
  }

  // Exact initial focus rectangle centered on Generation 1 (Lachamaiah + Shivamma)
  const rootUnit = topUnitIds.length > 0 ? units.get(topUnitIds[0]) : undefined;
  const rootGenHeight = genMaxHeight.get(1) ?? PERSON_CARD_HEIGHT;
  const rootOwnWidth = rootUnit
    ? rootUnit.primaryIds.length === 2
      ? getSize(rootUnit.primaryIds[0]).width +
        SPOUSE_GAP +
        getSize(rootUnit.primaryIds[1]).width
      : getSize(rootUnit.primaryIds[0]).width
    : PERSON_CARD_WIDTH * 2 + SPOUSE_GAP;
  const rootFocus = rootUnit
    ? {
        x: rootUnit.xCenter,
        y: (genTopY.get(1) ?? 0) + rootGenHeight / 2 + 24,
        zoom: 1.0,
        width: rootOwnWidth + 96,
        height: rootGenHeight + 140,
      }
    : { x: 0, y: rootGenHeight / 2, zoom: 1, width: 560, height: 280 };

  return {
    people: enrichedPeople,
    relationships,
    nodes,
    edges,
    rootAncestorIds: rootPeople.map((r) => r.id),
    rootFocus,
    stats: {
      totalPeople: people.length,
      totalRelationships: relationships.length,
      maxGeneration,
      livingCount: people.filter((p) => p.isLiving).length,
    },
  };
}
