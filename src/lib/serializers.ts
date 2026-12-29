import type {
  AuditLogDTO,
  PendingChangeDTO,
  PersonDTO,
  RelationshipDTO,
} from "./types";
import type {
  AuditLogRecord,
  PendingChangeRecord,
  PersonRecord,
  RelationshipRecord,
} from "./store";

export function serializePerson(p: PersonRecord): PersonDTO {
  return {
    id: p.id,
    firstName: p.firstName,
    lastName: p.lastName,
    displayName: p.displayName,
    alternateName: p.alternateName,
    gender: p.gender,
    birthYear: p.birthYear,
    birthDate: p.birthDate,
    deathYear: p.deathYear,
    deathDate: p.deathDate,
    isLiving: p.isLiving,
    photoUrl: p.photoUrl,
    location: p.location,
    occupation: p.occupation,
    bio: p.bio,
    isRootAncestor: p.isRootAncestor,
    rootOrder: p.rootOrder,
    generationOverride: p.generationOverride,
    branchLabel: p.branchLabel,
  };
}

export function serializeRelationship(r: RelationshipRecord): RelationshipDTO {
  return {
    id: r.id,
    type: r.type,
    fromPersonId: r.fromPersonId,
    toPersonId: r.toPersonId,
    marriageYear: r.marriageYear,
    notes: r.notes,
  };
}

export function serializePendingChange(c: PendingChangeRecord): PendingChangeDTO {
  return {
    id: c.id,
    requestType: c.requestType,
    status: c.status,
    submitterName: c.submitterName,
    submitterEmail: c.submitterEmail,
    submitterRelation: c.submitterRelation,
    submitterNote: c.submitterNote,
    targetPersonId: c.targetPersonId,
    targetRelationshipId: c.targetRelationshipId,
    affectedBranch: c.affectedBranch,
    baseSnapshot: c.baseSnapshot ?? null,
    proposedData: c.proposedData ?? {},
    diffSummary: Array.isArray(c.diffSummary) ? c.diffSummary : [],
    duplicateWarnings: Array.isArray(c.duplicateWarnings) ? c.duplicateWarnings : null,
    emailStatus: c.emailStatus,
    emailError: c.emailError,
    emailSentAt: c.emailSentAt,
    reviewedAt: c.reviewedAt,
    reviewedByEmail: c.reviewedByEmail,
    reviewChannel: c.reviewChannel,
    reviewerNote: c.reviewerNote,
    appliedEntityId: c.appliedEntityId,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function serializeAuditLog(log: AuditLogRecord): AuditLogDTO {
  return {
    id: log.id,
    pendingChangeId: log.pendingChangeId,
    action: log.action,
    requestType: log.requestType,
    summary: log.summary,
    affectedBranch: log.affectedBranch,
    submitterName: log.submitterName,
    actorType: log.actorType,
    actorEmail: log.actorEmail,
    beforeSnapshot: log.beforeSnapshot ?? null,
    afterSnapshot: log.afterSnapshot ?? null,
    diffSummary: Array.isArray(log.diffSummary) ? log.diffSummary : null,
    note: log.note,
    createdAt: log.createdAt,
  };
}
