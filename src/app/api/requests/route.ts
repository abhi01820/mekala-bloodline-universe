import { NextResponse } from "next/server";
import { createId, mutateStore, type PendingChangeRecord } from "@/lib/store";
import { generateActionTokenPair } from "@/lib/auth";
import { sendApprovalNotificationEmail } from "@/lib/email";
import {
  computeNewPersonDiff,
  computePersonEditDiff,
  computeRelationshipDiff,
  resolveBranchPath,
} from "@/lib/diff";
import { serializePerson, serializeRelationship } from "@/lib/serializers";
import {
  buildDisplayName,
  createChangeRequestSchema,
  detectDuplicatePeople,
  validateRelationshipIntegrity,
} from "@/lib/validation";
import type { BatchOperation, DiffEntry, DuplicateWarning, RelationshipDTO } from "@/lib/types";
import { canonicalPair, formatRelationshipLabel } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }

    const parsed = createChangeRequestSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: firstIssue?.message || "Please check your submission details.",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const tokens = generateActionTokenPair();

    const staged = await mutateStore<{
      error?: string;
      status?: number;
      record?: PendingChangeRecord;
    }>((store) => {
      const livePeople = store.people.map(serializePerson);
      const liveRelationships = store.relationships.map(serializeRelationship);
      const personMap = new Map(livePeople.map((p) => [p.id, p]));
      const relMap = new Map(liveRelationships.map((r) => [r.id, r]));

      let targetPersonId: string | null = null;
      let targetRelationshipId: string | null = null;
      let affectedBranch = "Lachamaiah + Shivamma";
      let baseSnapshot: Record<string, unknown> | null = null;
      let proposedData: Record<string, unknown> = {};
      let diffSummary: DiffEntry[] = [];
      let duplicateWarnings: DuplicateWarning[] = [];

      if (data.requestType === "ADD_PERSON") {
        const p = data.payload.person;
        const displayName = buildDisplayName(p.firstName, p.lastName, p.displayName);
        const conn = data.payload.connection ?? null;

        let connectionSummary: string | null = null;
        const relatedParentIds: string[] = [];

        if (conn?.relatedPersonId) {
          const anchor = personMap.get(conn.relatedPersonId);
          if (!anchor) {
            return {
              save: false,
              result: { error: "The selected family member to connect to does not exist.", status: 400 },
            };
          }
          targetPersonId = anchor.id;
          affectedBranch = resolveBranchPath(anchor.id, livePeople, liveRelationships);

          if (conn.relationRole === "CHILD") {
            relatedParentIds.push(anchor.id);
            if (conn.secondaryParentId) {
              const second = personMap.get(conn.secondaryParentId);
              if (!second) {
                return {
                  save: false,
                  result: { error: "Selected second parent not found.", status: 400 },
                };
              }
              if (second.id !== anchor.id) relatedParentIds.push(second.id);
              connectionSummary = `Child of ${anchor.displayName} & ${second.displayName}`;
            } else {
              connectionSummary = `Child of ${anchor.displayName}`;
            }
            for (const pid of relatedParentIds) {
              const parent = personMap.get(pid);
              if (parent?.birthYear != null && p.birthYear != null && parent.birthYear >= p.birthYear) {
                return {
                  save: false,
                  result: {
                    error: `Birth year (${p.birthYear}) must be after parent ${parent.displayName}'s birth year (${parent.birthYear}).`,
                    status: 400,
                  },
                };
              }
            }
          } else if (conn.relationRole === "PARENT") {
            if (anchor.birthYear != null && p.birthYear != null && p.birthYear >= anchor.birthYear) {
              return {
                save: false,
                result: {
                  error: `Parent birth year (${p.birthYear}) must be before ${anchor.displayName}'s birth year (${anchor.birthYear}).`,
                  status: 400,
                },
              };
            }
            connectionSummary = `Parent of ${anchor.displayName}`;
          } else if (conn.relationRole === "SPOUSE") {
            connectionSummary = conn.marriageYear
              ? `Spouse of ${anchor.displayName} (m. ${conn.marriageYear})`
              : `Spouse of ${anchor.displayName}`;
          } else if (conn.relationRole === "SIBLING") {
            connectionSummary = `Sibling of ${anchor.displayName}`;
            const anchorParents = liveRelationships
              .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === anchor.id)
              .map((r) => r.fromPersonId);
            relatedParentIds.push(...anchorParents);
          }
        }

        duplicateWarnings = detectDuplicatePeople(
          {
            displayName,
            firstName: p.firstName,
            lastName: p.lastName,
            birthYear: p.birthYear ?? null,
            relatedParentIds,
          },
          livePeople,
          liveRelationships
        );

        for (const ep of store.pendingChanges) {
          if (ep.requestType !== "ADD_PERSON" || ep.status !== "PENDING") continue;
          const epPerson = (
            ep.proposedData as { person?: { displayName?: string; firstName?: string; lastName?: string } }
          )?.person;
          if (!epPerson) continue;
          const epName = buildDisplayName(
            epPerson.firstName || "",
            epPerson.lastName,
            epPerson.displayName
          );
          if (epName.toLowerCase() === displayName.toLowerCase()) {
            duplicateWarnings.push({
              severity: "warning",
              reason: `There is already a pending request by ${ep.submitterName} to add "${epName}".`,
            });
          }
        }

        const normalizedPerson = { ...p, displayName };
        proposedData = { person: normalizedPerson, connection: conn };
        diffSummary = computeNewPersonDiff(normalizedPerson, connectionSummary);
      } else if (data.requestType === "EDIT_PERSON") {
        const target = personMap.get(data.payload.personId);
        if (!target) {
          return {
            save: false,
            result: { error: "Selected family member not found.", status: 404 },
          };
        }
        const mergedUpdates = { ...data.payload.updates };
        const nextFirst = mergedUpdates.firstName ?? target.firstName;
        const nextLast = mergedUpdates.lastName ?? target.lastName;
        if (
          (mergedUpdates.firstName !== undefined || mergedUpdates.lastName !== undefined) &&
          mergedUpdates.displayName === undefined
        ) {
          mergedUpdates.displayName = buildDisplayName(nextFirst, nextLast);
        }

        const nextBirth =
          mergedUpdates.birthYear !== undefined ? mergedUpdates.birthYear : target.birthYear;
        const nextDeath =
          mergedUpdates.deathYear !== undefined ? mergedUpdates.deathYear : target.deathYear;
        if (nextBirth != null && nextDeath != null && nextDeath < nextBirth) {
          return {
            save: false,
            result: { error: "Death year cannot be earlier than birth year.", status: 400 },
          };
        }

        diffSummary = computePersonEditDiff(target, mergedUpdates);
        if (diffSummary.length === 0) {
          return {
            save: false,
            result: {
              error: "No changes were detected compared to the existing profile.",
              status: 400,
            },
          };
        }

        if (mergedUpdates.displayName && mergedUpdates.displayName !== target.displayName) {
          duplicateWarnings = detectDuplicatePeople(
            {
              displayName: mergedUpdates.displayName,
              firstName: nextFirst,
              lastName: nextLast,
              birthYear: nextBirth,
            },
            livePeople,
            liveRelationships,
            target.id
          );
        }

        targetPersonId = target.id;
        affectedBranch = resolveBranchPath(target.id, livePeople, liveRelationships);
        baseSnapshot = target as unknown as Record<string, unknown>;
        proposedData = { personId: target.id, updates: mergedUpdates };
      } else if (data.requestType === "ADD_RELATIONSHIP") {
        const check = validateRelationshipIntegrity(data.payload, livePeople, liveRelationships);
        if (!check.valid) {
          return { save: false, result: { error: check.error, status: 400 } };
        }
        const fromPerson = personMap.get(data.payload.fromPersonId)!;
        const toPerson = personMap.get(data.payload.toPersonId)!;
        const [normFrom, normTo] =
          data.payload.type === "PARENT_CHILD"
            ? [data.payload.fromPersonId, data.payload.toPersonId]
            : canonicalPair(data.payload.fromPersonId, data.payload.toPersonId);

        for (const pr of store.pendingChanges) {
          if (pr.requestType !== "ADD_RELATIONSHIP" || pr.status !== "PENDING") continue;
          const pd = pr.proposedData as unknown as RelationshipDTO;
          if (!pd?.type) continue;
          const [pf, pt] =
            pd.type === "PARENT_CHILD"
              ? [pd.fromPersonId, pd.toPersonId]
              : canonicalPair(pd.fromPersonId, pd.toPersonId);
          if (pd.type === data.payload.type && pf === normFrom && pt === normTo) {
            duplicateWarnings.push({
              severity: "warning",
              reason: `${pr.submitterName} already submitted a pending ${formatRelationshipLabel(pd.type)} link between these two members.`,
            });
          }
        }

        targetPersonId = toPerson.id;
        affectedBranch = resolveBranchPath(toPerson.id, livePeople, liveRelationships);
        proposedData = {
          type: data.payload.type,
          fromPersonId: normFrom,
          toPersonId: normTo,
          marriageYear: data.payload.marriageYear ?? null,
          notes: data.payload.notes ?? null,
        };
        diffSummary = computeRelationshipDiff("ADD", {
          type: data.payload.type,
          fromName: fromPerson.displayName,
          toName: toPerson.displayName,
          marriageYear: data.payload.marriageYear ?? null,
          notes: data.payload.notes ?? null,
        });
      } else if (data.requestType === "EDIT_RELATIONSHIP") {
        const existing = relMap.get(data.payload.relationshipId);
        if (!existing) {
          return {
            save: false,
            result: { error: "Selected relationship not found.", status: 404 },
          };
        }
        const fromPerson = personMap.get(existing.fromPersonId);
        const toPerson = personMap.get(existing.toPersonId);
        diffSummary = computeRelationshipDiff(
          "EDIT",
          {
            type: existing.type,
            fromName: fromPerson?.displayName ?? "Unknown",
            toName: toPerson?.displayName ?? "Unknown",
            marriageYear: data.payload.marriageYear ?? null,
            notes: data.payload.notes ?? null,
          },
          existing
        );
        if (diffSummary.length === 0) {
          return {
            save: false,
            result: { error: "No relationship changes detected.", status: 400 },
          };
        }
        targetRelationshipId = existing.id;
        targetPersonId = existing.toPersonId;
        affectedBranch = resolveBranchPath(existing.toPersonId, livePeople, liveRelationships);
        baseSnapshot = existing as unknown as Record<string, unknown>;
        proposedData = data.payload as unknown as Record<string, unknown>;
      } else if (data.requestType === "REMOVE_RELATIONSHIP") {
        const existing = relMap.get(data.payload.relationshipId);
        if (!existing) {
          return {
            save: false,
            result: { error: "Selected relationship not found.", status: 404 },
          };
        }
        const fromPerson = personMap.get(existing.fromPersonId);
        const toPerson = personMap.get(existing.toPersonId);
        diffSummary = computeRelationshipDiff(
          "REMOVE",
          {
            type: existing.type,
            fromName: fromPerson?.displayName ?? "Unknown",
            toName: toPerson?.displayName ?? "Unknown",
          },
          existing,
          data.payload.reason ?? null
        );
        targetRelationshipId = existing.id;
        targetPersonId = existing.toPersonId;
        affectedBranch = resolveBranchPath(existing.toPersonId, livePeople, liveRelationships);
        baseSnapshot = existing as unknown as Record<string, unknown>;
        proposedData = data.payload as unknown as Record<string, unknown>;
      } else if (data.requestType === "BATCH_UPDATE") {
        const ops = data.payload.operations as BatchOperation[];
        const workingPeople = livePeople.map((p) => ({ ...p }));
        const workingRels = liveRelationships.map((r) => ({ ...r }));
        const workingMap = new Map(workingPeople.map((p) => [p.id, p]));
        const branchSet = new Set<string>();
        const batchBaseSnapshots: Record<string, unknown> = {};

        for (const op of ops) {
          if (op.kind === "ADD_PERSON") {
            const p = op.person;
            const displayName = buildDisplayName(p.firstName, p.lastName, p.displayName);
            const conn = op.connection ?? null;
            let connText = "Unlinked";

            const warnings = detectDuplicatePeople(
              {
                displayName,
                firstName: p.firstName,
                lastName: p.lastName,
                relatedParentIds:
                  conn?.relationRole === "CHILD"
                    ? [conn.relatedPersonId, ...(conn.secondaryParentId ? [conn.secondaryParentId] : [])]
                    : [],
              },
              workingPeople,
              workingRels
            );
            duplicateWarnings.push(...warnings);

            const syntheticPerson = {
              id: op.tempId,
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
            };
            workingPeople.push(syntheticPerson);
            workingMap.set(op.tempId, syntheticPerson);

            if (conn?.relatedPersonId) {
              const anchor = workingMap.get(conn.relatedPersonId);
              if (!anchor) {
                return {
                  save: false,
                  result: { error: `Connected member for "${displayName}" was not found.`, status: 400 },
                };
              }
              if (!anchor.id.startsWith("draft-")) {
                branchSet.add(resolveBranchPath(anchor.id, livePeople, liveRelationships));
                if (!targetPersonId) targetPersonId = anchor.id;
              }
              if (conn.relationRole === "CHILD") {
                const second = conn.secondaryParentId ? workingMap.get(conn.secondaryParentId) : null;
                connText = second
                  ? `Child of ${anchor.displayName} & ${second.displayName}`
                  : `Child of ${anchor.displayName}`;
                workingRels.push({
                  id: `tmp-r-${workingRels.length}`,
                  type: "PARENT_CHILD",
                  fromPersonId: anchor.id,
                  toPersonId: op.tempId,
                  marriageYear: null,
                  notes: null,
                });
                if (second && second.id !== anchor.id) {
                  workingRels.push({
                    id: `tmp-r-${workingRels.length}`,
                    type: "PARENT_CHILD",
                    fromPersonId: second.id,
                    toPersonId: op.tempId,
                    marriageYear: null,
                    notes: null,
                  });
                }
              } else if (conn.relationRole === "SPOUSE") {
                connText = `Wife / Husband of ${anchor.displayName}`;
                workingRels.push({
                  id: `tmp-r-${workingRels.length}`,
                  type: "SPOUSE",
                  fromPersonId: anchor.id,
                  toPersonId: op.tempId,
                  marriageYear: null,
                  notes: null,
                });
              } else if (conn.relationRole === "PARENT") {
                connText = `Parent of ${anchor.displayName}`;
                workingRels.push({
                  id: `tmp-r-${workingRels.length}`,
                  type: "PARENT_CHILD",
                  fromPersonId: op.tempId,
                  toPersonId: anchor.id,
                  marriageYear: null,
                  notes: null,
                });
              } else if (conn.relationRole === "SIBLING") {
                connText = `Sibling of ${anchor.displayName}`;
                workingRels.push({
                  id: `tmp-r-${workingRels.length}`,
                  type: "SIBLING",
                  fromPersonId: anchor.id,
                  toPersonId: op.tempId,
                  marriageYear: null,
                  notes: null,
                });
              }
            }

            diffSummary.push({
              field: `add-${op.tempId}`,
              label: `Add: ${displayName}`,
              before: "— (New member)",
              after: p.photoUrl ? `${connText} (with photo)` : connText,
            });
          } else if (op.kind === "EDIT_PERSON") {
            const target = workingMap.get(op.personId);
            if (!target) {
              return {
                save: false,
                result: { error: "One of the edited family members could not be found.", status: 404 },
              };
            }
            if (!op.personId.startsWith("draft-")) {
              if (!batchBaseSnapshots[op.personId]) {
                batchBaseSnapshots[op.personId] = { ...target };
              }
              branchSet.add(resolveBranchPath(op.personId, livePeople, liveRelationships));
              if (!targetPersonId) targetPersonId = op.personId;
            }
            const personDiffs = computePersonEditDiff(target, op.updates);
            for (const d of personDiffs) {
              diffSummary.push({
                field: `${op.personId}.${d.field}`,
                label: `${target.displayName} · ${d.label}`,
                before: d.before,
                after: d.after,
              });
            }
            Object.assign(target, op.updates);
          } else if (op.kind === "ADD_RELATIONSHIP") {
            const check = validateRelationshipIntegrity(op, workingPeople, workingRels);
            if (!check.valid) {
              return { save: false, result: { error: check.error, status: 400 } };
            }
            const fromPerson = workingMap.get(op.fromPersonId)!;
            const toPerson = workingMap.get(op.toPersonId)!;
            if (!toPerson.id.startsWith("draft-")) {
              branchSet.add(resolveBranchPath(toPerson.id, livePeople, liveRelationships));
              if (!targetPersonId) targetPersonId = toPerson.id;
            }
            workingRels.push({
              id: `tmp-r-${workingRels.length}`,
              type: op.type,
              fromPersonId: op.fromPersonId,
              toPersonId: op.toPersonId,
              marriageYear: null,
              notes: null,
            });
            diffSummary.push({
              field: `add-rel-${workingRels.length}`,
              label: "Add Relationship",
              before: "— (Not linked)",
              after: `${fromPerson.displayName} — ${formatRelationshipLabel(op.type)} — ${toPerson.displayName}`,
            });
          } else if (op.kind === "REMOVE_RELATIONSHIP") {
            const idx = workingRels.findIndex((r) => r.id === op.relationshipId);
            if (idx === -1) {
              return {
                save: false,
                result: { error: "One of the relationships to remove no longer exists.", status: 404 },
              };
            }
            const [removed] = workingRels.splice(idx, 1);
            const fromName = workingMap.get(removed.fromPersonId)?.displayName || "Unknown";
            const toName = workingMap.get(removed.toPersonId)?.displayName || "Unknown";
            if (!removed.toPersonId.startsWith("draft-")) {
              branchSet.add(resolveBranchPath(removed.toPersonId, livePeople, liveRelationships));
            }
            diffSummary.push({
              field: `rem-rel-${op.relationshipId}`,
              label: "Remove Relationship",
              before: `${fromName} — ${formatRelationshipLabel(removed.type)} — ${toName}`,
              after: "Removed",
            });
          } else if (op.kind === "DELETE_PERSON") {
            const target = workingMap.get(op.personId);
            if (!target) {
              return {
                save: false,
                result: { error: "One of the family members to delete could not be found.", status: 404 },
              };
            }
            if (target.isRootAncestor) {
              return {
                save: false,
                result: {
                  error: "Root ancestors (Lachamaiah & Shivamma) cannot be deleted.",
                  status: 400,
                },
              };
            }
            if (!op.personId.startsWith("draft-")) {
              if (!batchBaseSnapshots[op.personId]) {
                batchBaseSnapshots[op.personId] = { ...target };
              }
              branchSet.add(resolveBranchPath(op.personId, livePeople, liveRelationships));
              if (!targetPersonId) targetPersonId = op.personId;
            }
            let linkedCount = 0;
            for (let i = workingRels.length - 1; i >= 0; i--) {
              const r = workingRels[i];
              if (r.fromPersonId === op.personId || r.toPersonId === op.personId) {
                workingRels.splice(i, 1);
                linkedCount += 1;
              }
            }
            const pIdx = workingPeople.findIndex((p) => p.id === op.personId);
            if (pIdx !== -1) workingPeople.splice(pIdx, 1);
            workingMap.delete(op.personId);

            diffSummary.push({
              field: `del-${op.personId}`,
              label: `Delete Member: ${target.displayName}`,
              before:
                linkedCount > 0
                  ? `On tree (${linkedCount} linked relationship${linkedCount === 1 ? "" : "s"})`
                  : "On tree",
              after: "Removed from family tree",
            });
          }
        }

        if (diffSummary.length === 0) {
          return {
            save: false,
            result: { error: "No changes were detected to submit.", status: 400 },
          };
        }

        affectedBranch =
          branchSet.size > 0
            ? Array.from(branchSet).slice(0, 3).join(" | ") +
              (branchSet.size > 3 ? ` (+${branchSet.size - 3} more)` : "")
            : "Lachamaiah + Shivamma";
        baseSnapshot = Object.keys(batchBaseSnapshots).length > 0 ? batchBaseSnapshots : null;
        proposedData = { operations: ops };
      }

      const now = new Date().toISOString();
      const record: PendingChangeRecord = {
        id: createId("req"),
        requestType: data.requestType,
        status: "PENDING",
        submitterName: data.submitterName,
        submitterEmail: data.submitterEmail ?? null,
        submitterRelation: data.submitterRelation ?? null,
        submitterNote: data.submitterNote ?? null,
        targetPersonId,
        targetRelationshipId,
        affectedBranch,
        baseSnapshot,
        proposedData,
        diffSummary,
        duplicateWarnings: duplicateWarnings.length > 0 ? duplicateWarnings : null,
        approveTokenHash: tokens.approveTokenHash,
        rejectTokenHash: tokens.rejectTokenHash,
        tokenExpiresAt: tokens.tokenExpiresAt.toISOString(),
        tokenUsedAt: null,
        emailStatus: "PENDING",
        emailError: null,
        emailSentAt: null,
        reviewedAt: null,
        reviewedById: null,
        reviewedByEmail: null,
        reviewChannel: null,
        reviewerNote: null,
        appliedEntityId: null,
        createdAt: now,
        updatedAt: now,
      };

      store.pendingChanges.unshift(record);
      return { save: true, result: { record } };
    });

    if (!staged.record) {
      return NextResponse.json(
        { error: staged.error || "Invalid request." },
        { status: staged.status || 400 }
      );
    }

    const created = staged.record;
    const emailResult = await sendApprovalNotificationEmail({
      requestId: created.id,
      requestType: created.requestType,
      submitterName: created.submitterName,
      submitterEmail: created.submitterEmail,
      submitterRelation: created.submitterRelation,
      submitterNote: created.submitterNote,
      affectedBranch: created.affectedBranch,
      diffSummary: created.diffSummary,
      duplicateWarnings: created.duplicateWarnings,
      rawApproveToken: tokens.rawApproveToken,
      rawRejectToken: tokens.rawRejectToken,
      expiresAt: tokens.tokenExpiresAt,
    });

    await mutateStore((store) => {
      const target = store.pendingChanges.find((c) => c.id === created.id);
      if (target) {
        target.emailStatus = emailResult.status;
        target.emailError = emailResult.error ?? null;
        target.emailSentAt = emailResult.status === "SENT" ? new Date().toISOString() : null;
        target.updatedAt = new Date().toISOString();
      }
      return { result: null, save: Boolean(target) };
    });

    return NextResponse.json(
      {
        id: created.id,
        status: "PENDING",
        affectedBranch: created.affectedBranch,
        emailStatus: emailResult.status,
        duplicateWarnings: created.duplicateWarnings ?? [],
        message:
          emailResult.status === "SENT"
            ? "Your request has been saved and sent to the admin's Gmail for approval. It will appear on the live tree once approved."
            : "Your request has been saved as Pending for admin approval. (Gmail notification is pending SMTP setup.)",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/requests error:", error);
    return NextResponse.json(
      { error: "Unable to submit your request right now. Please try again." },
      { status: 500 }
    );
  }
}
