import { z } from "zod";
import type { DuplicateWarning, PersonDTO, RelationshipDTO, RelationshipTypeValue } from "./types";
import { canonicalPair, makeNormalizedKey } from "./utils";

export const safePhotoUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith("/uploads/") || val.startsWith("/api/uploads/")) {
        return !val.includes("..");
      }
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "Photo URL must be an https://, http://, or uploaded photo path." }
  );

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalYear = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined || val === "") return null;
    const num = Number(val);
    if (!Number.isInteger(num)) return NaN;
    return num;
  })
  .refine((val) => val === null || (Number.isInteger(val) && val >= 1600 && val <= 2100), {
    message: "Year must be between 1600 and 2100.",
  });

export const submitterSchema = z.object({
  submitterName: z.string().trim().min(2, "Please enter your name.").max(120),
  submitterEmail: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(180)
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => (v && v.length > 0 ? v : null)),
  submitterRelation: optionalTrimmedString(120),
  submitterNote: optionalTrimmedString(1000),
});

export const personFieldsSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required.").max(100),
    lastName: z
      .string()
      .trim()
      .max(100)
      .optional()
      .default("")
      .transform((v) => v.trim()),
    displayName: z
      .string()
      .trim()
      .max(160)
      .optional()
      .transform((v) => (v ? v.trim() : "")),
    alternateName: optionalTrimmedString(120),
    gender: z.enum(["MALE", "FEMALE", "OTHER", "UNKNOWN"]).default("UNKNOWN"),
    birthYear: optionalYear,
    birthDate: optionalTrimmedString(40),
    deathYear: optionalYear,
    deathDate: optionalTrimmedString(40),
    isLiving: z.boolean().default(true),
    photoUrl: safePhotoUrlSchema
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    location: optionalTrimmedString(160),
    occupation: optionalTrimmedString(160),
    bio: optionalTrimmedString(2000),
    branchLabel: optionalTrimmedString(120),
  })
  .refine(
    (data) => {
      if (data.birthYear && data.deathYear && data.deathYear < data.birthYear) {
        return false;
      }
      return true;
    },
    { message: "Death year cannot be earlier than birth year.", path: ["deathYear"] }
  );

export const addPersonRequestSchema = submitterSchema.extend({
  requestType: z.literal("ADD_PERSON"),
  payload: z.object({
    person: personFieldsSchema,
    connection: z
      .object({
        relatedPersonId: z.string().trim().min(1),
        relationRole: z.enum(["CHILD", "PARENT", "SPOUSE", "SIBLING"]),
        secondaryParentId: optionalTrimmedString(120),
        marriageYear: optionalYear,
        notes: optionalTrimmedString(500),
      })
      .optional()
      .nullable(),
  }),
});

export const editPersonRequestSchema = submitterSchema.extend({
  requestType: z.literal("EDIT_PERSON"),
  payload: z.object({
    personId: z.string().trim().min(1, "Select a person to edit."),
    updates: z
      .object({
        firstName: z.string().trim().min(1).max(100).optional(),
        lastName: z.string().trim().max(100).optional(),
        displayName: z.string().trim().min(1).max(160).optional(),
        alternateName: optionalTrimmedString(120),
        gender: z.enum(["MALE", "FEMALE", "OTHER", "UNKNOWN"]).optional(),
        birthYear: optionalYear.optional(),
        birthDate: optionalTrimmedString(40),
        deathYear: optionalYear.optional(),
        deathDate: optionalTrimmedString(40),
        isLiving: z.boolean().optional(),
        photoUrl: safePhotoUrlSchema
          .optional()
          .nullable()
          .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
        location: optionalTrimmedString(160),
        occupation: optionalTrimmedString(160),
        bio: optionalTrimmedString(2000),
        branchLabel: optionalTrimmedString(120),
      })
      .refine((obj) => Object.keys(obj).length > 0, {
        message: "Please make at least one change before submitting.",
      }),
  }),
});

export const addRelationshipRequestSchema = submitterSchema.extend({
  requestType: z.literal("ADD_RELATIONSHIP"),
  payload: z.object({
    type: z.enum(["PARENT_CHILD", "SPOUSE", "SIBLING"]),
    fromPersonId: z.string().trim().min(1, "Select the first family member."),
    toPersonId: z.string().trim().min(1, "Select the second family member."),
    marriageYear: optionalYear,
    notes: optionalTrimmedString(500),
  }),
});

export const editRelationshipRequestSchema = submitterSchema.extend({
  requestType: z.literal("EDIT_RELATIONSHIP"),
  payload: z.object({
    relationshipId: z.string().trim().min(1),
    marriageYear: optionalYear,
    notes: optionalTrimmedString(500),
  }),
});

export const removeRelationshipRequestSchema = submitterSchema.extend({
  requestType: z.literal("REMOVE_RELATIONSHIP"),
  payload: z.object({
    relationshipId: z.string().trim().min(1),
    reason: optionalTrimmedString(500),
  }),
});

export const batchOperationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ADD_PERSON"),
    tempId: z.string().trim().min(1).max(120),
    person: personFieldsSchema,
    connection: z
      .object({
        relatedPersonId: z.string().trim().min(1),
        relationRole: z.enum(["CHILD", "PARENT", "SPOUSE", "SIBLING"]),
        secondaryParentId: optionalTrimmedString(120),
      })
      .optional()
      .nullable(),
  }),
  z.object({
    kind: z.literal("EDIT_PERSON"),
    personId: z.string().trim().min(1),
      updates: z
        .object({
          firstName: z.string().trim().min(1).max(100).optional(),
          lastName: z.string().trim().max(100).optional(),
          displayName: z.string().trim().min(1).max(160).optional(),
          gender: z.enum(["MALE", "FEMALE", "OTHER", "UNKNOWN"]).optional(),
          photoUrl: safePhotoUrlSchema
            .optional()
            .nullable()
            .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
        })
      .refine((obj) => Object.keys(obj).length > 0, {
        message: "At least one field must be updated.",
      }),
  }),
  z.object({
    kind: z.literal("ADD_RELATIONSHIP"),
    type: z.enum(["PARENT_CHILD", "SPOUSE", "SIBLING"]),
    fromPersonId: z.string().trim().min(1),
    toPersonId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal("REMOVE_RELATIONSHIP"),
    relationshipId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal("DELETE_PERSON"),
    personId: z.string().trim().min(1),
  }),
]);

export const batchUpdateRequestSchema = submitterSchema.extend({
  requestType: z.literal("BATCH_UPDATE"),
  payload: z.object({
    operations: z
      .array(batchOperationSchema)
      .min(1, "Please make at least one edit before saving.")
      .max(100, "Please save up to 100 changes at a time."),
  }),
});

export const createChangeRequestSchema = z.discriminatedUnion("requestType", [
  addPersonRequestSchema,
  editPersonRequestSchema,
  addRelationshipRequestSchema,
  editRelationshipRequestSchema,
  removeRelationshipRequestSchema,
  batchUpdateRequestSchema,
]);

export const decisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewerNote: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const loginSchema = z.object({
  password: z.string().min(1, "Enter your password."),
});

export function buildDisplayName(firstName: string, lastName?: string | null, explicit?: string | null): string {
  const cleanedExplicit = explicit?.trim();
  if (cleanedExplicit) return cleanedExplicit;
  return [firstName.trim(), (lastName || "").trim()].filter(Boolean).join(" ").trim();
}

export function detectDuplicatePeople(
  candidate: {
    displayName: string;
    firstName: string;
    lastName?: string | null;
    birthYear?: number | null;
    relatedParentIds?: string[];
  },
  existingPeople: PersonDTO[],
  existingRelationships: RelationshipDTO[],
  excludePersonId?: string
): DuplicateWarning[] {
  const warnings: DuplicateWarning[] = [];
  const candidateNorm = makeNormalizedKey(candidate.displayName);
  const candidateFirst = makeNormalizedKey(candidate.firstName);
  const candidateParents = new Set(candidate.relatedParentIds || []);

  const parentsOf = new Map<string, Set<string>>();
  for (const rel of existingRelationships) {
    if (rel.type !== "PARENT_CHILD") continue;
    const set = parentsOf.get(rel.toPersonId) ?? new Set<string>();
    set.add(rel.fromPersonId);
    parentsOf.set(rel.toPersonId, set);
  }

  for (const person of existingPeople) {
    if (excludePersonId && person.id === excludePersonId) continue;

    const existingNorm = makeNormalizedKey(person.displayName);
    const existingFirst = makeNormalizedKey(person.firstName);

    if (existingNorm === candidateNorm) {
      const sameYear =
        candidate.birthYear != null &&
        person.birthYear != null &&
        candidate.birthYear === person.birthYear;
      warnings.push({
        severity: sameYear ? "high" : "warning",
        reason: sameYear
          ? `Exact match on name "${person.displayName}" and birth year ${person.birthYear}.`
          : `Another family member is already named "${person.displayName}".`,
        existingPersonId: person.id,
        existingPersonName: person.displayName,
      });
      continue;
    }

    const personParents = parentsOf.get(person.id);
    const sharesParent =
      candidateParents.size > 0 &&
      personParents &&
      Array.from(candidateParents).some((pid) => personParents.has(pid));

    if (sharesParent && existingFirst === candidateFirst) {
      warnings.push({
        severity: "high",
        reason: `"${person.displayName}" already exists as a child in the same branch with the same first name.`,
        existingPersonId: person.id,
        existingPersonName: person.displayName,
      });
      continue;
    }

    if (
      candidate.birthYear != null &&
      person.birthYear != null &&
      candidate.birthYear === person.birthYear &&
      existingFirst === candidateFirst
    ) {
      warnings.push({
        severity: "warning",
        reason: `Possible duplicate: "${person.displayName}" shares the same first name and birth year (${person.birthYear}).`,
        existingPersonId: person.id,
        existingPersonName: person.displayName,
      });
    }
  }

  return warnings;
}

/**
 * Checks whether adding `edge` violates genealogical integrity:
 * - Self-relationship
 * - Unknown person IDs
 * - Exact duplicate relationship
 * - Ancestor/descendant cycle (cannot be your own ancestor or descendant)
 * - Direct conflict (spouse or sibling with an existing parent/child or ancestor)
 * - More than 2 biological/primary parents (warning or error? We return clear error if > 2? Wait: allow step-parents? Better to block > 2 only if exact duplicate, and warn in duplicateWarnings, OR enforce max 2? No, step/adoptive parents happen in real families—let's keep cycles/self/conflicts strictly blocked!)
 */
export function validateRelationshipIntegrity(
  candidate: {
    type: RelationshipTypeValue;
    fromPersonId: string;
    toPersonId: string;
  },
  existingPeople: PersonDTO[],
  existingRelationships: RelationshipDTO[]
): { valid: boolean; error?: string } {
  const personMap = new Map(existingPeople.map((p) => [p.id, p]));
  if (!personMap.has(candidate.fromPersonId) || !personMap.has(candidate.toPersonId)) {
    return { valid: false, error: "One or both selected family members could not be found." };
  }

  if (candidate.fromPersonId === candidate.toPersonId) {
    return { valid: false, error: "A person cannot have a relationship with themselves." };
  }

  const [normFrom, normTo] =
    candidate.type === "PARENT_CHILD"
      ? [candidate.fromPersonId, candidate.toPersonId]
      : canonicalPair(candidate.fromPersonId, candidate.toPersonId);

  const duplicate = existingRelationships.find((r) => {
    if (r.type !== candidate.type) return false;
    if (r.type === "PARENT_CHILD") {
      return r.fromPersonId === normFrom && r.toPersonId === normTo;
    }
    const [rf, rt] = canonicalPair(r.fromPersonId, r.toPersonId);
    return rf === normFrom && rt === normTo;
  });

  if (duplicate) {
    return { valid: false, error: "This exact relationship already exists on the family tree." };
  }

  // Build parent -> children map for ancestor cycle check
  const childrenMap = new Map<string, string[]>();
  for (const r of existingRelationships) {
    if (r.type === "PARENT_CHILD") {
      const list = childrenMap.get(r.fromPersonId) ?? [];
      list.push(r.toPersonId);
      childrenMap.set(r.fromPersonId, list);
    }
  }

  const isDescendant = (ancestorId: string, targetId: string): boolean => {
    const visited = new Set<string>();
    const stack = [ancestorId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === targetId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const kids = childrenMap.get(current) ?? [];
      for (const kid of kids) stack.push(kid);
    }
    return false;
  };

  if (candidate.type === "PARENT_CHILD") {
    // Reject if `toPersonId` (child) is already an ancestor of `fromPersonId` (parent) -> cycle!
    if (isDescendant(normTo, normFrom)) {
      return {
        valid: false,
        error: "Invalid relationship: this would create a circular ancestor loop.",
      };
    }

    // Reject if already spouses or siblings
    const [pf, pt] = canonicalPair(normFrom, normTo);
    const conflict = existingRelationships.find((r) => {
      if (r.type === "PARENT_CHILD") return false;
      const [rf, rt] = canonicalPair(r.fromPersonId, r.toPersonId);
      return rf === pf && rt === pt;
    });
    if (conflict) {
      return {
        valid: false,
        error:
          conflict.type === "SPOUSE"
            ? "Invalid relationship: two spouses cannot also be parent and child."
            : "Invalid relationship: two siblings cannot also be parent and child.",
      };
    }
  }

  if (candidate.type === "SPOUSE" || candidate.type === "SIBLING") {
    // Cannot marry or be sibling of a direct ancestor/descendant
    if (isDescendant(normFrom, normTo) || isDescendant(normTo, normFrom)) {
      return {
        valid: false,
        error:
          candidate.type === "SPOUSE"
            ? "Invalid relationship: a person cannot be marked as the spouse of their ancestor or descendant."
            : "Invalid relationship: a person cannot be marked as the sibling of their ancestor or descendant.",
      };
    }
  }

  // Birth year sanity check for parent-child
  if (candidate.type === "PARENT_CHILD") {
    const parent = personMap.get(normFrom);
    const child = personMap.get(normTo);
    if (
      parent?.birthYear != null &&
      child?.birthYear != null &&
      parent.birthYear >= child.birthYear
    ) {
      return {
        valid: false,
        error: `Invalid relationship: parent (${parent.displayName}, b. ${parent.birthYear}) cannot be born in or after child (${child.displayName}, b. ${child.birthYear}).`,
      };
    }
  }

  return { valid: true };
}
