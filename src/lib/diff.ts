import type { DiffEntry, PersonDTO, RelationshipDTO } from "./types";
import { formatDisplayValue, formatGenderLabel, formatRelationshipLabel } from "./utils";

const PERSON_FIELD_LABELS: Array<{ key: keyof PersonDTO; label: string }> = [
  { key: "displayName", label: "Display Name" },
  { key: "firstName", label: "First Name" },
  { key: "lastName", label: "Last Name" },
  { key: "alternateName", label: "Alternate / Telugu Name" },
  { key: "gender", label: "Gender" },
  { key: "birthYear", label: "Birth Year" },
  { key: "birthDate", label: "Birth Date" },
  { key: "deathYear", label: "Death Year" },
  { key: "deathDate", label: "Death Date" },
  { key: "isLiving", label: "Living" },
  { key: "photoUrl", label: "Photo" },
  { key: "location", label: "Location" },
  { key: "occupation", label: "Occupation" },
  { key: "bio", label: "Biography" },
  { key: "branchLabel", label: "Branch Label" },
];

function prettyValue(key: string, value: unknown): string {
  if (key === "gender" && typeof value === "string") {
    return formatGenderLabel(value as PersonDTO["gender"]);
  }
  return formatDisplayValue(value);
}

export function computePersonEditDiff(
  existing: PersonDTO,
  updates: Partial<Record<keyof PersonDTO, unknown>>
): DiffEntry[] {
  const diffs: DiffEntry[] = [];
  for (const { key, label } of PERSON_FIELD_LABELS) {
    if (!(key in updates) || updates[key] === undefined) continue;
    const beforeVal = existing[key];
    const afterVal = updates[key];
    const normBefore = beforeVal === "" ? null : beforeVal ?? null;
    const normAfter = afterVal === "" ? null : afterVal ?? null;
    if (normBefore === normAfter) continue;
    diffs.push({
      field: key,
      label,
      before: prettyValue(key, normBefore),
      after: prettyValue(key, normAfter),
    });
  }
  return diffs;
}

export function computeNewPersonDiff(
  person: Record<string, unknown>,
  connectionSummary?: string | null
): DiffEntry[] {
  const diffs: DiffEntry[] = [];
  for (const { key, label } of PERSON_FIELD_LABELS) {
    const val = person[key];
    if (val === undefined || val === null || val === "") continue;
    diffs.push({
      field: key,
      label,
      before: "— (New member)",
      after: prettyValue(key, val),
    });
  }
  if (connectionSummary) {
    diffs.push({
      field: "connection",
      label: "Family Connection",
      before: "— (New link)",
      after: connectionSummary,
    });
  }
  return diffs;
}

export function computeRelationshipDiff(
  mode: "ADD" | "EDIT" | "REMOVE",
  rel: {
    type: RelationshipDTO["type"];
    fromName: string;
    toName: string;
    marriageYear?: number | null;
    notes?: string | null;
  },
  existing?: {
    marriageYear?: number | null;
    notes?: string | null;
  },
  reason?: string | null
): DiffEntry[] {
  const labelText = `${rel.fromName} — ${formatRelationshipLabel(rel.type)} — ${rel.toName}`;
  if (mode === "ADD") {
    const diffs: DiffEntry[] = [
      { field: "relationship", label: "Relationship", before: "— (Not linked)", after: labelText },
    ];
    if (rel.marriageYear != null) {
      diffs.push({
        field: "marriageYear",
        label: "Marriage Year",
        before: "—",
        after: String(rel.marriageYear),
      });
    }
    if (rel.notes) {
      diffs.push({ field: "notes", label: "Notes", before: "—", after: rel.notes });
    }
    return diffs;
  }

  if (mode === "REMOVE") {
    const diffs: DiffEntry[] = [
      { field: "relationship", label: "Relationship", before: labelText, after: "Removed" },
    ];
    if (reason) {
      diffs.push({ field: "reason", label: "Reason", before: "—", after: reason });
    }
    return diffs;
  }

  const diffs: DiffEntry[] = [];
  if (existing && rel.marriageYear !== existing.marriageYear) {
    diffs.push({
      field: "marriageYear",
      label: "Marriage Year",
      before: formatDisplayValue(existing.marriageYear),
      after: formatDisplayValue(rel.marriageYear),
    });
  }
  if (existing && (rel.notes ?? null) !== (existing.notes ?? null)) {
    diffs.push({
      field: "notes",
      label: "Notes",
      before: formatDisplayValue(existing.notes),
      after: formatDisplayValue(rel.notes),
    });
  }
  return diffs;
}

/**
 * Resolves the human-readable family branch path up to Generation 1 (Lachamaiah + Shivamma).
 */
export function resolveBranchPath(
  personId: string | null | undefined,
  people: PersonDTO[],
  relationships: RelationshipDTO[]
): string {
  if (!personId) return "Lachamaiah + Shivamma (Unlinked Branch)";
  const personMap = new Map(people.map((p) => [p.id, p]));
  const start = personMap.get(personId);
  if (!start) return "Lachamaiah + Shivamma";

  if (start.isRootAncestor) {
    return "Generation 1: Lachamaiah + Shivamma (Root Ancestors)";
  }

  const parentsOf = new Map<string, string[]>();
  const spousesOf = new Map<string, string[]>();
  for (const r of relationships) {
    if (r.type === "PARENT_CHILD") {
      const list = parentsOf.get(r.toPersonId) ?? [];
      list.push(r.fromPersonId);
      parentsOf.set(r.toPersonId, list);
    } else if (r.type === "SPOUSE") {
      const a = spousesOf.get(r.fromPersonId) ?? [];
      a.push(r.toPersonId);
      spousesOf.set(r.fromPersonId, a);
      const b = spousesOf.get(r.toPersonId) ?? [];
      b.push(r.fromPersonId);
      spousesOf.set(r.toPersonId, b);
    }
  }

  // BFS upward from person (or spouse if married into the tree) to reach root ancestors
  const walk = (startId: string): string[] | null => {
    const queue: Array<{ id: string; path: string[] }> = [{ id: startId, path: [startId] }];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const { id, path } = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const p = personMap.get(id);
      if (p?.isRootAncestor) {
        return path.reverse();
      }
      const parents = parentsOf.get(id) ?? [];
      for (const pid of parents) {
        if (!visited.has(pid)) {
          queue.push({ id: pid, path: [...path, pid] });
        }
      }
    }
    return null;
  };

  let path = walk(personId);
  if (!path) {
    const spouses = spousesOf.get(personId) ?? [];
    for (const sid of spouses) {
      path = walk(sid);
      if (path) {
        path = [...path, personId];
        break;
      }
    }
  }

  if (!path || path.length === 0) {
    const branchSuffix = start.branchLabel ? ` (${start.branchLabel})` : "";
    return `${start.displayName}${branchSuffix}`;
  }

  const names = path.map((id, idx) => {
    const p = personMap.get(id);
    if (idx === 0 && p?.isRootAncestor) return "Lachamaiah + Shivamma";
    return p?.displayName ?? "Unknown";
  });

  // Deduplicate adjacent identical labels
  const deduped = names.filter((n, i) => i === 0 || n !== names[i - 1]);
  const branchTag = start.branchLabel ? ` [${start.branchLabel}]` : "";
  return `${deduped.join(" → ")}${branchTag}`;
}
