export type GenderValue = "MALE" | "FEMALE" | "OTHER" | "UNKNOWN";

export type RelationshipTypeValue = "PARENT_CHILD" | "SPOUSE" | "SIBLING";

export type ChangeRequestTypeValue =
  | "ADD_PERSON"
  | "EDIT_PERSON"
  | "ADD_RELATIONSHIP"
  | "EDIT_RELATIONSHIP"
  | "REMOVE_RELATIONSHIP"
  | "BATCH_UPDATE";

export type BatchOperation =
  | {
      kind: "ADD_PERSON";
      tempId: string;
      person: {
        firstName: string;
        lastName?: string;
        displayName?: string;
        gender: GenderValue;
        isLiving: boolean;
        photoUrl?: string | null;
      };
      connection?: {
        relatedPersonId: string;
        relationRole: "CHILD" | "PARENT" | "SPOUSE" | "SIBLING";
        secondaryParentId?: string | null;
      } | null;
    }
    | {
      kind: "EDIT_PERSON";
      personId: string;
      updates: {
        firstName?: string;
        lastName?: string;
        displayName?: string;
        gender?: GenderValue;
        photoUrl?: string | null;
      };
    }
  | {
      kind: "ADD_RELATIONSHIP";
      type: RelationshipTypeValue;
      fromPersonId: string;
      toPersonId: string;
    }
  | {
      kind: "REMOVE_RELATIONSHIP";
      relationshipId: string;
    }
  | {
      kind: "DELETE_PERSON";
      personId: string;
    };

export interface BatchUpdatePayload {
  operations: BatchOperation[];
}

export type ChangeStatusValue = "PENDING" | "APPROVED" | "REJECTED";

export type EmailStatusValue = "PENDING" | "SENT" | "FAILED" | "NOT_CONFIGURED";

export type AuditActionValue = "APPROVED" | "REJECTED" | "DIRECT_ADMIN_UPDATE";

export interface PersonDTO {
  id: string;
  firstName: string;
  lastName: string;
  displayName: string;
  alternateName: string | null;
  gender: GenderValue;
  birthYear: number | null;
  birthDate: string | null;
  deathYear: number | null;
  deathDate: string | null;
  isLiving: boolean;
  photoUrl: string | null;
  location: string | null;
  occupation: string | null;
  bio: string | null;
  isRootAncestor: boolean;
  rootOrder: number | null;
  generationOverride: number | null;
  branchLabel: string | null;
  generation?: number;
}

export interface RelationshipDTO {
  id: string;
  type: RelationshipTypeValue;
  fromPersonId: string;
  toPersonId: string;
  marriageYear: number | null;
  notes: string | null;
}

export interface DiffEntry {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface DuplicateWarning {
  severity: "warning" | "high";
  reason: string;
  existingPersonId?: string;
  existingPersonName?: string;
}

export interface TreePersonNodeData extends Record<string, unknown> {
  kind: "person";
  person: PersonDTO;
  generation: number;
  branchPath: string;
  parentCount: number;
  spouseCount: number;
  childCount: number;
  cardWidth?: number;
  cardHeight?: number;
  portraitSize?: number;
  isSelected?: boolean;
}

export interface TreeUnionNodeData extends Record<string, unknown> {
  kind: "union";
  label: string;
  marriageYear: number | null;
  generation: number;
  isRootUnion: boolean;
}

export interface TreeNodePayload {
  id: string;
  type: "personNode" | "unionNode";
  position: { x: number; y: number };
  data: TreePersonNodeData | TreeUnionNodeData;
}

export interface TreeEdgePayload {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type: "smoothstep" | "straight";
  animated?: boolean;
  style?: Record<string, string | number>;
  label?: string;
  data?: {
    relationshipId?: string;
    relationshipType: RelationshipTypeValue | "UNION_LINK" | "UNION_CHILD";
  };
}

export interface TreeResponseDTO {
  people: PersonDTO[];
  relationships: RelationshipDTO[];
  nodes: TreeNodePayload[];
  edges: TreeEdgePayload[];
  rootAncestorIds: string[];
  rootFocus: {
    x: number;
    y: number;
    zoom: number;
    width: number;
    height: number;
  };
  stats: {
    totalPeople: number;
    totalRelationships: number;
    maxGeneration: number;
    livingCount: number;
  };
}

export interface AddPersonPayload {
  person: {
    firstName: string;
    lastName?: string;
    displayName?: string;
    alternateName?: string | null;
    gender: GenderValue;
    birthYear?: number | null;
    birthDate?: string | null;
    deathYear?: number | null;
    deathDate?: string | null;
    isLiving: boolean;
    photoUrl?: string | null;
    location?: string | null;
    occupation?: string | null;
    bio?: string | null;
    branchLabel?: string | null;
  };
  connection?: {
    relatedPersonId: string;
    relationRole: "CHILD" | "PARENT" | "SPOUSE" | "SIBLING";
    secondaryParentId?: string | null;
    marriageYear?: number | null;
    notes?: string | null;
  } | null;
}

export interface EditPersonPayload {
  personId: string;
  updates: {
    firstName?: string;
    lastName?: string;
    displayName?: string;
    alternateName?: string | null;
    gender?: GenderValue;
    birthYear?: number | null;
    birthDate?: string | null;
    deathYear?: number | null;
    deathDate?: string | null;
    isLiving?: boolean;
    photoUrl?: string | null;
    location?: string | null;
    occupation?: string | null;
    bio?: string | null;
    branchLabel?: string | null;
  };
}

export interface RelationshipChangePayload {
  type: RelationshipTypeValue;
  fromPersonId: string;
  toPersonId: string;
  marriageYear?: number | null;
  notes?: string | null;
}

export interface RemoveRelationshipPayload {
  relationshipId: string;
  reason?: string | null;
}

export interface PendingChangeDTO {
  id: string;
  requestType: ChangeRequestTypeValue;
  status: ChangeStatusValue;
  submitterName: string;
  submitterEmail: string | null;
  submitterRelation: string | null;
  submitterNote: string | null;
  targetPersonId: string | null;
  targetRelationshipId: string | null;
  affectedBranch: string;
  baseSnapshot: Record<string, unknown> | null;
  proposedData: Record<string, unknown>;
  diffSummary: DiffEntry[];
  duplicateWarnings: DuplicateWarning[] | null;
  emailStatus: EmailStatusValue;
  emailError: string | null;
  emailSentAt: string | null;
  reviewedAt: string | null;
  reviewedByEmail: string | null;
  reviewChannel: string | null;
  reviewerNote: string | null;
  appliedEntityId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDTO {
  id: string;
  pendingChangeId: string | null;
  action: AuditActionValue;
  requestType: ChangeRequestTypeValue;
  summary: string;
  affectedBranch: string;
  submitterName: string;
  actorType: string;
  actorEmail: string;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  diffSummary: DiffEntry[] | null;
  note: string | null;
  createdAt: string;
}
