import {
  createId,
  deleteStoredPhoto,
  mutateStore,
  stripPersonRecord,
  stripRelationshipRecord,
  type FamilyTreeStore,
  type PendingChangeRecord,
  type PersonRecord,
  type RelationshipRecord,
} from "./store";
import type {
  AddPersonPayload,
  BatchUpdatePayload,
  EditPersonPayload,
  RelationshipChangePayload,
  RelationshipTypeValue,
  RemoveRelationshipPayload,
} from "./types";
import { buildDisplayName, validateRelationshipIntegrity } from "./validation";
import { canonicalPair, makeNormalizedKey } from "./utils";

export interface DecisionInput {
  pendingChangeId: string;
  decision: "APPROVE" | "REJECT";
  actorEmail: string;
  actorType: "ADMIN_DASHBOARD" | "GMAIL_LINK";
  adminUserId?: string | null;
  reviewerNote?: string | null;
}

export interface DecisionResult {
  ok: boolean;
  status: number;
  error?: string;
  appliedEntityId?: string | null;
  decision?: "APPROVED" | "REJECTED";
  summary?: string;
}

function collectProposedPhotoUrls(request: PendingChangeRecord): string[] {
  const urls: string[] = [];
  if (request.requestType === "ADD_PERSON") {
    const p = request.proposedData as unknown as AddPersonPayload;
    if (p?.person?.photoUrl) urls.push(p.person.photoUrl);
  } else if (request.requestType === "EDIT_PERSON") {
    const p = request.proposedData as unknown as EditPersonPayload;
    if (p?.updates?.photoUrl) urls.push(p.updates.photoUrl);
  } else if (request.requestType === "BATCH_UPDATE") {
    const p = request.proposedData as unknown as BatchUpdatePayload;
    for (const op of p?.operations ?? []) {
      if (op.kind === "ADD_PERSON" && op.person.photoUrl) {
        urls.push(op.person.photoUrl);
      } else if (op.kind === "EDIT_PERSON" && op.updates.photoUrl) {
        urls.push(op.updates.photoUrl);
      }
    }
  }
  return urls;
}

function collectReferencedPhotoUrls(store: FamilyTreeStore): Set<string> {
  const refs = new Set<string>();
  for (const person of store.people) {
    if (person.photoUrl) refs.add(person.photoUrl);
  }
  for (const req of store.pendingChanges) {
    if (req.status !== "PENDING") continue;
    for (const url of collectProposedPhotoUrls(req)) {
      refs.add(url);
    }
  }
  return refs;
}

/**
 * Atomically approves or rejects a pending request under the serialized store mutex.
 * Guarantees idempotency (cannot approve/reject twice) and preserves concurrent edits
 * by patching only fields changed relative to `baseSnapshot`.
 * After saving, deletes replaced/rejected/deleted uploaded photos that are no longer
 * referenced by any live member or pending request.
 */
export async function processPendingDecision(input: DecisionInput): Promise<DecisionResult> {
  try {
    const { result, photosToDelete } = await mutateStore<{
      result: DecisionResult;
      photosToDelete: string[];
    }>((store) => {
      const request = store.pendingChanges.find((c) => c.id === input.pendingChangeId);

      if (!request) {
        return {
          save: false,
          result: {
            result: { ok: false, status: 404, error: "Pending request not found." },
            photosToDelete: [],
          },
        };
      }

      if (request.status !== "PENDING") {
        return {
          save: false,
          result: {
            result: {
              ok: false,
              status: 409,
              error: `This request was already ${request.status.toLowerCase()} on ${request.reviewedAt ?? "a previous visit"}.`,
            },
            photosToDelete: [],
          },
        };
      }

      const now = new Date().toISOString();

      if (input.decision === "REJECT") {
        const candidatePhotos = collectProposedPhotoUrls(request);

        request.status = "REJECTED";
        request.reviewedAt = now;
        request.reviewedById = input.adminUserId ?? null;
        request.reviewedByEmail = input.actorEmail;
        request.reviewChannel = input.actorType;
        request.reviewerNote = input.reviewerNote ?? null;
        request.tokenUsedAt = input.actorType === "GMAIL_LINK" ? now : request.tokenUsedAt;
        request.approveTokenHash = null;
        request.rejectTokenHash = null;
        request.updatedAt = now;

        const summary = `Rejected ${request.requestType.replace(/_/g, " ").toLowerCase()} submitted by ${request.submitterName}.`;

        store.auditLogs.unshift({
          id: createId("audit"),
          pendingChangeId: request.id,
          action: "REJECTED",
          requestType: request.requestType,
          summary,
          affectedBranch: request.affectedBranch,
          submitterName: request.submitterName,
          actorType: input.actorType,
          actorEmail: input.actorEmail,
          adminUserId: input.adminUserId ?? null,
          beforeSnapshot: request.baseSnapshot ?? null,
          afterSnapshot: null,
          diffSummary: request.diffSummary,
          note: input.reviewerNote ?? null,
          createdAt: now,
        });

        const referenced = collectReferencedPhotoUrls(store);
        const unreferenced = Array.from(new Set(candidatePhotos)).filter(
          (url) => !referenced.has(url)
        );

        return {
          save: true,
          result: {
            result: { ok: true, status: 200, decision: "REJECTED", summary },
            photosToDelete: unreferenced,
          },
        };
      }

      // APPROVE path
      const livePeople = store.people.map(stripPersonRecord);
      const liveRelationships = store.relationships.map(stripRelationshipRecord);

      let appliedEntityId: string | null = null;
      let afterSnapshot: Record<string, unknown> | null = null;
      let beforeSnapshot: Record<string, unknown> | null = request.baseSnapshot ?? null;
      let summary = "";

      const candidateOldPhotos = new Set<string>();
      const abort = (status: number, error: string) => ({
        save: false,
        result: {
          result: { ok: false, status, error },
          photosToDelete: [] as string[],
        },
      });

      const stagedPeople: PersonRecord[] = [];
      const stagedRelationships: RelationshipRecord[] = [];

      if (request.requestType === "ADD_PERSON") {
        const proposed = request.proposedData as unknown as AddPersonPayload;
        const p = proposed.person;
        const displayName = buildDisplayName(p.firstName, p.lastName, p.displayName);

        const created: PersonRecord = {
          id: createId("person"),
          firstName: p.firstName,
          lastName: p.lastName ?? "",
          displayName,
          alternateName: p.alternateName ?? null,
          gender: p.gender,
          birthYear: p.birthYear ?? null,
          birthDate: p.birthDate ?? null,
          deathYear: p.deathYear ?? null,
          deathDate: p.deathDate ?? null,
          isLiving: p.isLiving,
          photoUrl: p.photoUrl ?? null,
          location: p.location ?? null,
          occupation: p.occupation ?? null,
          bio: p.bio ?? null,
          isRootAncestor: false,
          rootOrder: null,
          generationOverride: null,
          branchLabel: p.branchLabel ?? null,
          normalizedKey: makeNormalizedKey(displayName),
          createdAt: now,
          updatedAt: now,
        };

        stagedPeople.push(created);
        appliedEntityId = created.id;

        if (proposed.connection?.relatedPersonId) {
          const conn = proposed.connection;
          const anchor = store.people.find((x) => x.id === conn.relatedPersonId);
          if (!anchor) {
            return abort(409, "The linked family member no longer exists on the live tree.");
          }

          const allPeopleWithNew = [...livePeople, stripPersonRecord(created)];
          const checkAndStageRel = (
            type: RelationshipTypeValue,
            fromId: string,
            toId: string,
            marriageYear?: number | null,
            notes?: string | null
          ): string | null => {
            const check = validateRelationshipIntegrity(
              { type, fromPersonId: fromId, toPersonId: toId },
              allPeopleWithNew,
              liveRelationships
            );
            if (!check.valid) return check.error || "Invalid relationship.";
            const [fromPersonId, toPersonId] =
              type === "PARENT_CHILD" ? [fromId, toId] : canonicalPair(fromId, toId);
            const rel: RelationshipRecord = {
              id: createId("rel"),
              type,
              fromPersonId,
              toPersonId,
              marriageYear: marriageYear ?? null,
              notes: notes ?? null,
              createdAt: now,
              updatedAt: now,
            };
            stagedRelationships.push(rel);
            liveRelationships.push(stripRelationshipRecord(rel));
            return null;
          };

          if (conn.relationRole === "CHILD") {
            const err1 = checkAndStageRel("PARENT_CHILD", anchor.id, created.id, null, conn.notes);
            if (err1) return abort(409, err1);
            if (conn.secondaryParentId && conn.secondaryParentId !== anchor.id) {
              const err2 = checkAndStageRel(
                "PARENT_CHILD",
                conn.secondaryParentId,
                created.id,
                null,
                conn.notes
              );
              if (err2) return abort(409, err2);
            }
          } else if (conn.relationRole === "PARENT") {
            const err1 = checkAndStageRel("PARENT_CHILD", created.id, anchor.id, null, conn.notes);
            if (err1) return abort(409, err1);
          } else if (conn.relationRole === "SPOUSE") {
            const err1 = checkAndStageRel(
              "SPOUSE",
              anchor.id,
              created.id,
              conn.marriageYear,
              conn.notes
            );
            if (err1) return abort(409, err1);
          } else if (conn.relationRole === "SIBLING") {
            const err1 = checkAndStageRel("SIBLING", anchor.id, created.id, null, conn.notes);
            if (err1) return abort(409, err1);
            const anchorParents = liveRelationships
              .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === anchor.id)
              .map((r) => r.fromPersonId);
            for (const pid of anchorParents) {
              const errP = checkAndStageRel("PARENT_CHILD", pid, created.id, null, conn.notes);
              if (errP) return abort(409, errP);
            }
          }
        }

        store.people.push(...stagedPeople);
        store.relationships.push(...stagedRelationships);
        afterSnapshot = created as unknown as Record<string, unknown>;
        summary = `Approved & added family member "${created.displayName}".`;
      } else if (request.requestType === "EDIT_PERSON") {
        const proposed = request.proposedData as unknown as EditPersonPayload;
        const current = store.people.find((p) => p.id === proposed.personId);
        if (!current) {
          return abort(409, "The target family member no longer exists.");
        }

        beforeSnapshot = { ...current } as unknown as Record<string, unknown>;
        const base = (request.baseSnapshot ?? {}) as Record<string, unknown>;
        const patch: Partial<PersonRecord> = {};

        const editableKeys: Array<keyof EditPersonPayload["updates"]> = [
          "firstName",
          "lastName",
          "displayName",
          "alternateName",
          "gender",
          "birthYear",
          "birthDate",
          "deathYear",
          "deathDate",
          "isLiving",
          "photoUrl",
          "location",
          "occupation",
          "bio",
          "branchLabel",
        ];

        for (const key of editableKeys) {
          if (!(key in proposed.updates) || proposed.updates[key] === undefined) continue;
          const newVal = proposed.updates[key];
          const baseVal = base[key];
          if (Object.keys(base).length === 0 || newVal !== baseVal) {
            (patch as Record<string, unknown>)[key] = newVal;
          }
        }

        const nextFirst = patch.firstName ?? current.firstName;
        const nextLast = patch.lastName ?? current.lastName;
        if ("displayName" in patch || "firstName" in patch || "lastName" in patch) {
          const nextDisplay = buildDisplayName(
            nextFirst,
            nextLast,
            patch.displayName ??
              (!("firstName" in patch) && !("lastName" in patch) ? current.displayName : undefined)
          );
          patch.displayName = nextDisplay;
          patch.normalizedKey = makeNormalizedKey(nextDisplay);
        }

        const nextBirth = "birthYear" in patch ? (patch.birthYear ?? null) : current.birthYear;
        const nextDeath = "deathYear" in patch ? (patch.deathYear ?? null) : current.deathYear;
        if (nextBirth != null && nextDeath != null && nextDeath < nextBirth) {
          return abort(409, "Updated death year cannot be earlier than birth year.");
        }

        if ("photoUrl" in patch && current.photoUrl && patch.photoUrl !== current.photoUrl) {
          candidateOldPhotos.add(current.photoUrl);
        }

        Object.assign(current, patch, { updatedAt: now });
        appliedEntityId = current.id;
        afterSnapshot = { ...current } as unknown as Record<string, unknown>;
        summary = `Approved profile updates for "${current.displayName}".`;
      } else if (request.requestType === "ADD_RELATIONSHIP") {
        const proposed = request.proposedData as unknown as RelationshipChangePayload;
        const check = validateRelationshipIntegrity(proposed, livePeople, liveRelationships);
        if (!check.valid) {
          return abort(409, check.error || "Invalid relationship.");
        }
        const [fromPersonId, toPersonId] =
          proposed.type === "PARENT_CHILD"
            ? [proposed.fromPersonId, proposed.toPersonId]
            : canonicalPair(proposed.fromPersonId, proposed.toPersonId);

        const created: RelationshipRecord = {
          id: createId("rel"),
          type: proposed.type,
          fromPersonId,
          toPersonId,
          marriageYear: proposed.marriageYear ?? null,
          notes: proposed.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        store.relationships.push(created);
        appliedEntityId = created.id;
        afterSnapshot = { ...created } as unknown as Record<string, unknown>;
        summary = `Approved new ${created.type.replace(/_/g, " ").toLowerCase()} relationship.`;
      } else if (request.requestType === "EDIT_RELATIONSHIP") {
        const proposed = request.proposedData as unknown as {
          relationshipId: string;
          marriageYear?: number | null;
          notes?: string | null;
        };
        const current = store.relationships.find((r) => r.id === proposed.relationshipId);
        if (!current) {
          return abort(409, "This relationship no longer exists.");
        }
        beforeSnapshot = { ...current } as unknown as Record<string, unknown>;
        if (proposed.marriageYear !== undefined) current.marriageYear = proposed.marriageYear;
        if (proposed.notes !== undefined) current.notes = proposed.notes;
        current.updatedAt = now;
        appliedEntityId = current.id;
        afterSnapshot = { ...current } as unknown as Record<string, unknown>;
        summary = `Approved relationship detail update.`;
      } else if (request.requestType === "REMOVE_RELATIONSHIP") {
        const proposed = request.proposedData as unknown as RemoveRelationshipPayload;
        const idx = store.relationships.findIndex((r) => r.id === proposed.relationshipId);
        if (idx === -1) {
          return abort(409, "This relationship was already removed.");
        }
        const [removed] = store.relationships.splice(idx, 1);
        beforeSnapshot = { ...removed } as unknown as Record<string, unknown>;
        appliedEntityId = removed.id;
        summary = `Approved removal of relationship.`;
      } else if (request.requestType === "BATCH_UPDATE") {
        const proposed = request.proposedData as unknown as BatchUpdatePayload;
        const tempIdMap = new Map<string, string>();
        const resolveId = (id: string) => tempIdMap.get(id) ?? id;
        const allPeople = [...livePeople];
        const allRels = [...liveRelationships];
        const newPeopleRecords: PersonRecord[] = [];
        const newRelRecords: RelationshipRecord[] = [];
        const removedRelIds = new Set<string>();
        const deletedPersonIds = new Set<string>();
        const editedPeople = new Map<string, Partial<PersonRecord>>();

        const pushRel = (
          type: RelationshipTypeValue,
          rawFromId: string,
          rawToId: string
        ): string | null => {
          const fromId = resolveId(rawFromId);
          const toId = resolveId(rawToId);
          const check = validateRelationshipIntegrity(
            { type, fromPersonId: fromId, toPersonId: toId },
            allPeople,
            allRels
          );
          if (!check.valid) return check.error || "Invalid relationship in batch.";
          const [fromPersonId, toPersonId] =
            type === "PARENT_CHILD" ? [fromId, toId] : canonicalPair(fromId, toId);
          const rel: RelationshipRecord = {
            id: createId("rel"),
            type,
            fromPersonId,
            toPersonId,
            marriageYear: null,
            notes: null,
            createdAt: now,
            updatedAt: now,
          };
          newRelRecords.push(rel);
          allRels.push(stripRelationshipRecord(rel));
          return null;
        };

        for (const op of proposed.operations) {
          if (op.kind === "ADD_PERSON") {
            const p = op.person;
            const displayName = buildDisplayName(p.firstName, p.lastName, p.displayName);
            const realId = createId("person");
            tempIdMap.set(op.tempId, realId);

            const created: PersonRecord = {
              id: realId,
              firstName: p.firstName,
              lastName: p.lastName ?? "",
              displayName,
              alternateName: null,
              gender: p.gender,
              birthYear: null,
              birthDate: null,
              deathYear: null,
              deathDate: null,
              isLiving: p.isLiving,
              photoUrl: p.photoUrl ?? null,
              location: null,
              occupation: null,
              bio: null,
              isRootAncestor: false,
              rootOrder: null,
              generationOverride: null,
              branchLabel: null,
              normalizedKey: makeNormalizedKey(displayName),
              createdAt: now,
              updatedAt: now,
            };
            newPeopleRecords.push(created);
            allPeople.push(stripPersonRecord(created));
            appliedEntityId = realId;

            if (op.connection?.relatedPersonId) {
              const anchorId = resolveId(op.connection.relatedPersonId);
              if (op.connection.relationRole === "CHILD") {
                const err1 = pushRel("PARENT_CHILD", anchorId, realId);
                if (err1) return abort(409, err1);
                if (op.connection.secondaryParentId) {
                  const secId = resolveId(op.connection.secondaryParentId);
                  if (secId !== anchorId) {
                    const err2 = pushRel("PARENT_CHILD", secId, realId);
                    if (err2) return abort(409, err2);
                  }
                }
              } else if (op.connection.relationRole === "PARENT") {
                const err1 = pushRel("PARENT_CHILD", realId, anchorId);
                if (err1) return abort(409, err1);
              } else if (op.connection.relationRole === "SPOUSE") {
                const err1 = pushRel("SPOUSE", anchorId, realId);
                if (err1) return abort(409, err1);
              } else if (op.connection.relationRole === "SIBLING") {
                const err1 = pushRel("SIBLING", anchorId, realId);
                if (err1) return abort(409, err1);
                const anchorParents = allRels
                  .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === anchorId)
                  .map((r) => r.fromPersonId);
                for (const pid of anchorParents) {
                  const errP = pushRel("PARENT_CHILD", pid, realId);
                  if (errP) return abort(409, errP);
                }
              }
            }
          } else if (op.kind === "EDIT_PERSON") {
            const realId = resolveId(op.personId);
            const target =
              newPeopleRecords.find((x) => x.id === realId) ??
              store.people.find((x) => x.id === realId);
            if (!target) {
              return abort(409, "Edited family member no longer exists.");
            }
            const patch: Partial<PersonRecord> = { ...(editedPeople.get(realId) ?? {}) };
            const prevPhoto = "photoUrl" in patch ? patch.photoUrl : target.photoUrl;
            if (op.updates.firstName !== undefined) patch.firstName = op.updates.firstName;
            if (op.updates.lastName !== undefined) patch.lastName = op.updates.lastName;
            if (op.updates.gender !== undefined) patch.gender = op.updates.gender;
            if (op.updates.photoUrl !== undefined) {
              if (prevPhoto && op.updates.photoUrl !== prevPhoto) {
                candidateOldPhotos.add(prevPhoto);
              }
              patch.photoUrl = op.updates.photoUrl;
            }
            if (op.updates.displayName !== undefined) {
              patch.displayName = op.updates.displayName;
              patch.normalizedKey = makeNormalizedKey(op.updates.displayName);
            } else if (op.updates.firstName !== undefined || op.updates.lastName !== undefined) {
              const nextDisplay = buildDisplayName(
                patch.firstName ?? target.firstName,
                patch.lastName ?? target.lastName
              );
              patch.displayName = nextDisplay;
              patch.normalizedKey = makeNormalizedKey(nextDisplay);
            }
            editedPeople.set(realId, patch);
            const dtoTarget = allPeople.find((x) => x.id === realId);
            if (dtoTarget) Object.assign(dtoTarget, patch);
          } else if (op.kind === "ADD_RELATIONSHIP") {
            const err1 = pushRel(op.type, op.fromPersonId, op.toPersonId);
            if (err1) return abort(409, err1);
          } else if (op.kind === "REMOVE_RELATIONSHIP") {
            const rIdx = allRels.findIndex((r) => r.id === op.relationshipId);
            if (rIdx === -1) {
              return abort(409, "A relationship in this batch was already removed.");
            }
            allRels.splice(rIdx, 1);
            removedRelIds.add(op.relationshipId);
          } else if (op.kind === "DELETE_PERSON") {
            const realId = resolveId(op.personId);
            const target =
              newPeopleRecords.find((x) => x.id === realId) ??
              store.people.find((x) => x.id === realId);
            if (!target) {
              return abort(409, "A family member to delete no longer exists.");
            }
            if (target.isRootAncestor) {
              return abort(409, "Root ancestors (Lachamaiah & Shivamma) cannot be deleted.");
            }
            if (target.photoUrl) candidateOldPhotos.add(target.photoUrl);
            const pendingPatch = editedPeople.get(realId);
            if (pendingPatch?.photoUrl) candidateOldPhotos.add(pendingPatch.photoUrl);
            deletedPersonIds.add(realId);
            const pIdx = allPeople.findIndex((x) => x.id === realId);
            if (pIdx !== -1) allPeople.splice(pIdx, 1);
            for (let i = allRels.length - 1; i >= 0; i--) {
              const r = allRels[i];
              if (r.fromPersonId === realId || r.toPersonId === realId) {
                removedRelIds.add(r.id);
                allRels.splice(i, 1);
              }
            }
            appliedEntityId = realId;
          }
        }

        // Also queue any uploaded photo in this batch that did not survive (e.g. replaced twice or draft deleted)
        for (const proposedUrl of collectProposedPhotoUrls(request)) {
          candidateOldPhotos.add(proposedUrl);
        }

        // Commit all staged changes atomically
        store.people.push(...newPeopleRecords.filter((p) => !deletedPersonIds.has(p.id)));
        for (const [id, patch] of editedPeople.entries()) {
          if (deletedPersonIds.has(id)) continue;
          const rec = store.people.find((p) => p.id === id);
          if (rec) Object.assign(rec, patch, { updatedAt: now });
        }
        if (deletedPersonIds.size > 0) {
          store.people = store.people.filter((p) => !deletedPersonIds.has(p.id));
        }
        store.relationships = store.relationships.filter(
          (r) =>
            !removedRelIds.has(r.id) &&
            !deletedPersonIds.has(r.fromPersonId) &&
            !deletedPersonIds.has(r.toPersonId)
        );
        store.relationships.push(
          ...newRelRecords.filter(
            (r) =>
              !removedRelIds.has(r.id) &&
              !deletedPersonIds.has(r.fromPersonId) &&
              !deletedPersonIds.has(r.toPersonId)
          )
        );

        afterSnapshot = { operationCount: proposed.operations.length };
        summary = `Approved ${proposed.operations.length} family tree update${proposed.operations.length === 1 ? "" : "s"} submitted by ${request.submitterName}.`;
      }

      request.status = "APPROVED";
      request.reviewedAt = now;
      request.reviewedById = input.adminUserId ?? null;
      request.reviewedByEmail = input.actorEmail;
      request.reviewChannel = input.actorType;
      request.reviewerNote = input.reviewerNote ?? null;
      request.tokenUsedAt = input.actorType === "GMAIL_LINK" ? now : request.tokenUsedAt;
      request.approveTokenHash = null;
      request.rejectTokenHash = null;
      request.appliedEntityId = appliedEntityId;
      request.updatedAt = now;

      store.auditLogs.unshift({
        id: createId("audit"),
        pendingChangeId: request.id,
        action: "APPROVED",
        requestType: request.requestType,
        summary,
        affectedBranch: request.affectedBranch,
        submitterName: request.submitterName,
        actorType: input.actorType,
        actorEmail: input.actorEmail,
        adminUserId: input.adminUserId ?? null,
        beforeSnapshot,
        afterSnapshot,
        diffSummary: request.diffSummary,
        note: input.reviewerNote ?? null,
        createdAt: now,
      });

      const referencedAfter = collectReferencedPhotoUrls(store);
      const unreferencedOldPhotos = Array.from(candidateOldPhotos).filter(
        (url) => !referencedAfter.has(url)
      );

      return {
        save: true,
        result: {
          result: { ok: true, status: 200, decision: "APPROVED", appliedEntityId, summary },
          photosToDelete: unreferencedOldPhotos,
        },
      };
    });

    if (photosToDelete.length > 0) {
      await Promise.all(photosToDelete.map((url) => deleteStoredPhoto(url)));
    }

    return result;
  } catch (error) {
    console.error("Error processing pending decision:", error);
    return { ok: false, status: 500, error: "Internal error while applying this change." };
  }
}
