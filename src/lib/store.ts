import crypto from "crypto";
import os from "os";
import path from "path";
import { mkdir, readFile, rename, unlink, writeFile } from "fs/promises";
import bcrypt from "bcryptjs";
import type {
  AuditActionValue,
  ChangeRequestTypeValue,
  ChangeStatusValue,
  DiffEntry,
  DuplicateWarning,
  EmailStatusValue,
  GenderValue,
  PersonDTO,
  RelationshipDTO,
  RelationshipTypeValue,
} from "./types";
import { canonicalPair, makeNormalizedKey } from "./utils";

export interface AdminUserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "ADMIN";
  createdAt: string;
  updatedAt: string;
}

export interface PersonRecord extends PersonDTO {
  normalizedKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface RelationshipRecord extends RelationshipDTO {
  createdAt: string;
  updatedAt: string;
}

export interface PendingChangeRecord {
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
  approveTokenHash: string | null;
  rejectTokenHash: string | null;
  tokenExpiresAt: string | null;
  tokenUsedAt: string | null;
  emailStatus: EmailStatusValue;
  emailError: string | null;
  emailSentAt: string | null;
  reviewedAt: string | null;
  reviewedById: string | null;
  reviewedByEmail: string | null;
  reviewChannel: string | null;
  reviewerNote: string | null;
  appliedEntityId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  pendingChangeId: string | null;
  action: AuditActionValue;
  requestType: ChangeRequestTypeValue;
  summary: string;
  affectedBranch: string;
  submitterName: string;
  actorType: string;
  actorEmail: string;
  adminUserId: string | null;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  diffSummary: DiffEntry[] | null;
  note: string | null;
  createdAt: string;
}

export interface FamilyTreeStore {
  version: number;
  appliedMigrations?: string[];
  adminUsers: AdminUserRecord[];
  people: PersonRecord[];
  relationships: RelationshipRecord[];
  pendingChanges: PendingChangeRecord[];
  auditLogs: AuditLogRecord[];
}

function isVercelRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function getStoreFilePath(): string {
  if (process.env.DATA_STORE_PATH) {
    return path.resolve(process.env.DATA_STORE_PATH);
  }
  // On Vercel, process.cwd() is read-only; use /tmp as an ephemeral fallback when no Redis/KV store is configured.
  if (isVercelRuntime()) {
    return path.join(os.tmpdir(), "mekala-family-tree.json");
  }
  return path.join(process.cwd(), "data", "family-tree.json");
}

function getRedisRestConfig(): { url: string; token: string } | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ""
  ).trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured(): boolean {
  return getRedisRestConfig() !== null;
}

export interface StorageStatus {
  mode: "redis" | "local-file" | "ephemeral-tmp";
  persistent: boolean;
  warning: string | null;
}

export function getStorageStatus(): StorageStatus {
  if (isRedisConfigured()) {
    return {
      mode: "redis",
      persistent: true,
      warning: null,
    };
  }
  if (isVercelRuntime()) {
    const hasTcpRedis = Boolean(process.env.REDIS_URL?.trim());
    return {
      mode: "ephemeral-tmp",
      persistent: false,
      warning: hasTcpRedis
        ? "Found REDIS_URL, but this app requires Upstash Redis REST credentials (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN) in Vercel Environment Variables. Without them, approved changes and photos will disappear after restarts."
        : "No persistent storage is connected on Vercel (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN missing). Approved changes only stay in temporary server memory and disappear after cold starts or redeploys, and photo uploads cannot be saved permanently. Connect Upstash Redis in Vercel → Storage and redeploy.",
    };
  }
  return {
    mode: "local-file",
    persistent: true,
    warning: null,
  };
}

const REDIS_STORE_KEY = "mekala:family-tree:v3";
const REDIS_PHOTO_KEY_PREFIX = "mekala:photo:";
const PHOTO_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidPhotoId(id: string): boolean {
  return PHOTO_ID_PATTERN.test(id);
}

interface StoredPhotoPayload {
  contentType: string;
  data: string; // base64
}

async function redisGetRaw(key: string): Promise<string | null> {
  const cfg = getRedisRestConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Redis GET failed (${res.status})`);
  }
  const data = (await res.json()) as { result?: string | null; error?: string };
  if (data.error) {
    throw new Error(`Redis GET error: ${data.error}`);
  }
  return typeof data.result === "string" ? data.result : null;
}

async function redisSetRaw(key: string, value: string): Promise<void> {
  const cfg = getRedisRestConfig();
  if (!cfg) return;
  const res = await fetch(`${cfg.url}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "text/plain",
    },
    body: value,
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Redis SET failed (${res.status})`);
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (data?.error) {
    throw new Error(`Redis SET error: ${data.error}`);
  }
}

async function redisDelRaw(key: string): Promise<void> {
  const cfg = getRedisRestConfig();
  if (!cfg) return;
  const res = await fetch(`${cfg.url}/del/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Redis DEL failed (${res.status})`);
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (data?.error) {
    throw new Error(`Redis DEL error: ${data.error}`);
  }
}

export function extractRedisPhotoId(photoUrl: string | null | undefined): string | null {
  if (!photoUrl || typeof photoUrl !== "string") return null;
  const prefix = "/api/uploads/";
  if (!photoUrl.startsWith(prefix)) return null;
  const id = photoUrl.slice(prefix.length).split(/[?#]/)[0];
  return isValidPhotoId(id) ? id : null;
}

export function extractLocalUploadFilename(photoUrl: string | null | undefined): string | null {
  if (!photoUrl || typeof photoUrl !== "string") return null;
  const prefix = "/uploads/";
  if (!photoUrl.startsWith(prefix)) return null;
  const name = photoUrl.slice(prefix.length).split(/[?#]/)[0];
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) return null;
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|gif)$/i.test(name)) return null;
  return name;
}

export async function deleteUploadedPhotoFromRedis(id: string): Promise<void> {
  if (!isValidPhotoId(id)) return;
  await redisDelRaw(`${REDIS_PHOTO_KEY_PREFIX}${id}`);
}

export async function deleteStoredPhoto(photoUrl: string | null | undefined): Promise<boolean> {
  if (!photoUrl) return false;
  try {
    const redisId = extractRedisPhotoId(photoUrl);
    if (redisId) {
      if (!isRedisConfigured()) return false;
      await deleteUploadedPhotoFromRedis(redisId);
      return true;
    }
    const localName = extractLocalUploadFilename(photoUrl);
    if (localName && !isVercelRuntime()) {
      const fullPath = path.join(process.cwd(), "public", "uploads", localName);
      await unlink(fullPath).catch((err: NodeJS.ErrnoException) => {
        if (err?.code !== "ENOENT") throw err;
      });
      return true;
    }
    return false;
  } catch (err) {
    console.warn(`Failed to delete old photo (${photoUrl}):`, err);
    return false;
  }
}

export async function saveUploadedPhotoToRedis(
  id: string,
  contentType: string,
  buffer: Buffer
): Promise<void> {
  if (!isValidPhotoId(id)) {
    throw new Error("Invalid photo ID.");
  }
  const payload: StoredPhotoPayload = {
    contentType,
    data: buffer.toString("base64"),
  };
  await redisSetRaw(`${REDIS_PHOTO_KEY_PREFIX}${id}`, JSON.stringify(payload));
}

export async function getUploadedPhotoFromRedis(
  id: string
): Promise<{ contentType: string; buffer: Buffer } | null> {
  if (!isValidPhotoId(id)) return null;
  const raw = await redisGetRaw(`${REDIS_PHOTO_KEY_PREFIX}${id}`);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Partial<StoredPhotoPayload>;
  if (typeof parsed.contentType !== "string" || typeof parsed.data !== "string") {
    return null;
  }
  return {
    contentType: parsed.contentType,
    buffer: Buffer.from(parsed.data, "base64"),
  };
}

function isValidStoreShape(parsed: unknown): parsed is FamilyTreeStore {
  if (!parsed || typeof parsed !== "object") return false;
  const s = parsed as Partial<FamilyTreeStore>;
  return (
    Array.isArray(s.people) &&
    Array.isArray(s.relationships) &&
    Array.isArray(s.pendingChanges) &&
    Array.isArray(s.auditLogs) &&
    Array.isArray(s.adminUsers)
  );
}

async function readStoreFromRedis(): Promise<FamilyTreeStore | null> {
  const raw = await redisGetRaw(REDIS_STORE_KEY);
  if (raw === null) return null;
  const parsed = JSON.parse(raw);
  if (!isValidStoreShape(parsed)) {
    throw new Error("Stored Redis family tree data has an invalid format.");
  }
  return parsed;
}

async function writeStoreToRedis(store: FamilyTreeStore): Promise<void> {
  await redisSetRaw(REDIS_STORE_KEY, JSON.stringify(store));
}

function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix = "id"): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

function makeSeedPerson(input: {
  id: string;
  firstName: string;
  lastName?: string;
  displayName: string;
  alternateName?: string | null;
  gender: GenderValue;
  birthYear?: number | null;
  deathYear?: number | null;
  isLiving: boolean;
  location?: string | null;
  occupation?: string | null;
  bio?: string | null;
  isRootAncestor?: boolean;
  rootOrder?: number | null;
  generationOverride?: number | null;
  branchLabel?: string | null;
}): PersonRecord {
  const ts = nowIso();
  return {
    id: input.id,
    firstName: input.firstName,
    lastName: input.lastName ?? "Mekala",
    displayName: input.displayName,
    alternateName: input.alternateName ?? null,
    gender: input.gender,
    birthYear: input.birthYear ?? null,
    birthDate: null,
    deathYear: input.deathYear ?? null,
    deathDate: null,
    isLiving: input.isLiving,
    photoUrl: null,
    location: input.location ?? null,
    occupation: input.occupation ?? null,
    bio: input.bio ?? null,
    isRootAncestor: input.isRootAncestor ?? false,
    rootOrder: input.rootOrder ?? null,
    generationOverride: input.generationOverride ?? null,
    branchLabel: input.branchLabel ?? null,
    normalizedKey: makeNormalizedKey(input.displayName),
    createdAt: ts,
    updatedAt: ts,
  };
}

function makeSeedRelationship(
  id: string,
  type: RelationshipTypeValue,
  fromId: string,
  toId: string,
  marriageYear: number | null = null,
  notes: string | null = null
): RelationshipRecord {
  const ts = nowIso();
  const [fromPersonId, toPersonId] =
    type === "PARENT_CHILD" ? [fromId, toId] : canonicalPair(fromId, toId);
  return {
    id,
    type,
    fromPersonId,
    toPersonId,
    marriageYear,
    notes,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function buildMekalaFamilySeed(): {
  people: PersonRecord[];
  relationships: RelationshipRecord[];
} {
  const people: PersonRecord[] = [];
  const relationships: RelationshipRecord[] = [];

  const addPerson = (
    id: string,
    displayName: string,
    gender: GenderValue,
    options?: {
      lastName?: string;
      alternateName?: string | null;
      isLiving?: boolean;
      isRootAncestor?: boolean;
      rootOrder?: number | null;
      generationOverride?: number | null;
      branchLabel?: string | null;
    }
  ) => {
    const cleaned = displayName.trim();
    const person = makeSeedPerson({
      id,
      firstName: cleaned,
      lastName: options?.lastName ?? "",
      displayName: cleaned,
      alternateName: options?.alternateName ?? null,
      gender,
      isLiving: options?.isLiving ?? true,
      isRootAncestor: options?.isRootAncestor ?? false,
      rootOrder: options?.rootOrder ?? null,
      generationOverride: options?.generationOverride ?? null,
      branchLabel: options?.branchLabel ?? null,
    });
    people.push(person);
    return id;
  };

  const addSpouse = (id: string, a: string, b: string, notes?: string | null) => {
    relationships.push(makeSeedRelationship(id, "SPOUSE", a, b, null, notes ?? null));
  };

  const addParents = (childId: string, parentA: string, parentB?: string) => {
    relationships.push(
      makeSeedRelationship(`rel-pc-${parentA}-${childId}`, "PARENT_CHILD", parentA, childId)
    );
    if (parentB) {
      relationships.push(
        makeSeedRelationship(`rel-pc-${parentB}-${childId}`, "PARENT_CHILD", parentB, childId)
      );
    }
  };

  // =========================================================
  // GENERATION 1 — ROOT ANCESTORS
  // =========================================================
  const lachamaiah = addPerson("gen1-lachamaiah", "Lachamaiah", "MALE", {
    isLiving: false,
    isRootAncestor: true,
    rootOrder: 1,
    generationOverride: 1,
    branchLabel: "Root Ancestors",
  });
  const shivamma = addPerson("gen1-shivamma", "Shivamma", "FEMALE", {
    isLiving: false,
    isRootAncestor: true,
    rootOrder: 2,
    generationOverride: 1,
    branchLabel: "Root Ancestors",
  });
  addSpouse("rel-root-union", lachamaiah, shivamma, "1st Generation Root Ancestors");

  // =========================================================
  // GENERATION 2 — CHILDREN OF LACHAMAIAH & SHIVAMMA
  // =========================================================
  const peddaLasmappa = addPerson("gen2-pedda-lasmappa", "Pedda Lasmappa", "MALE", {
    isLiving: false,
    rootOrder: 1,
    branchLabel: "Pedda Lasmappa Branch",
  });
  const chinnaLasmappa = addPerson("gen2-chinna-lasmappa", "Chinna Lasmappa", "MALE", {
    isLiving: false,
    rootOrder: 2,
    branchLabel: "Chinna Lasmappa Branch",
  });
  const balappa = addPerson("gen2-balappa", "Balappa", "MALE", {
    isLiving: false,
    rootOrder: 3,
    branchLabel: "Balappa Branch",
  });
  const ramappa = addPerson("gen2-ramappa", "Ramappa (Ramayya)", "MALE", {
    isLiving: false,
    rootOrder: 4,
    branchLabel: "Ramappa Branch",
  });
  const sathyammaG2 = addPerson("gen2-sathyamma", "Sathyamma", "FEMALE", {
    isLiving: false,
    rootOrder: 5,
    branchLabel: "Ramappa Branch",
  });

  for (const child of [peddaLasmappa, chinnaLasmappa, balappa, ramappa]) {
    addParents(child, lachamaiah, shivamma);
  }
  addSpouse("rel-ramappa-sathyamma", ramappa, sathyammaG2);

  // =========================================================
  // BALAPPA BRANCH — DIWAKAR & VARAMMA
  // =========================================================
  const balappaBranch = buildBalappaFamilyAddition();
  people.push(...balappaBranch.people);
  relationships.push(...balappaBranch.relationships);

  // =========================================================
  // GENERATION 3 — CHILDREN OF RAMAPPA & SATHYAMMA (7)
  // =========================================================
  const joseph = addPerson("gen3-joseph", "Joseph", "UNKNOWN", {
    rootOrder: 1,
    branchLabel: "Joseph Branch",
  });
  const manohara = addPerson("gen3-manohara", "Manohara", "FEMALE", {
    rootOrder: 2,
    branchLabel: "Manohara Branch",
  });
  const johnwesely = addPerson("gen3-johnwesely", "Johnwesely", "MALE", {
    rootOrder: 3,
    branchLabel: "Johnwesely Family",
  });
  const premala = addPerson("gen3-premala", "Premala", "UNKNOWN", {
    rootOrder: 4,
    branchLabel: "Premala Branch",
  });
  const suvarna = addPerson("gen3-suvarna", "Suvarna", "FEMALE", {
    rootOrder: 5,
    branchLabel: "Suvarna Family",
  });
  const prakasham = addPerson("gen3-prakasham", "Prakasham", "MALE", {
    rootOrder: 6,
    branchLabel: "Prakasham Family",
  });
  const sulochana = addPerson("gen3-sulochana", "Sulochana", "FEMALE", {
    rootOrder: 7,
    branchLabel: "Sulochana Family",
  });

  for (const child of [joseph, manohara, johnwesely, premala, suvarna, prakasham, sulochana]) {
    addParents(child, ramappa, sathyammaG2);
  }

  // =========================================================
  // 1. JOHNWESELY FAMILY
  // =========================================================
  const sunandhamma = addPerson("gen3-sunandhamma", "Sunandhamma", "FEMALE", {
    rootOrder: 10,
    branchLabel: "Johnwesely Family",
  });
  addSpouse("rel-johnwesely-sunandhamma", johnwesely, sunandhamma);

  const prabhakar = addPerson("gen4-prabhakar", "Prabhakar", "MALE", {
    rootOrder: 1,
    branchLabel: "Johnwesely Family",
  });
  const swarnaLatha = addPerson("gen4-swarna-latha", "Swarna Latha (Kamala)", "FEMALE", {
    rootOrder: 2,
    branchLabel: "Johnwesely Family",
  });
  addParents(prabhakar, johnwesely, sunandhamma);
  addSpouse("rel-prabhakar-swarna", prabhakar, swarnaLatha);
  addParents(addPerson("gen5-jayakar", "Jayakar (Bunny)", "UNKNOWN", { branchLabel: "Johnwesely Family" }), prabhakar, swarnaLatha);
  addParents(addPerson("gen5-kamalakar", "Kamalakar (Chinna)", "UNKNOWN", { branchLabel: "Johnwesely Family" }), prabhakar, swarnaLatha);

  const bhaskar = addPerson("gen4-bhaskar", "Bhaskar", "MALE", {
    rootOrder: 3,
    branchLabel: "Johnwesely Family",
  });
  const shakunthala = addPerson("gen4-shakunthala", "Shakunthala (Pushpa)", "FEMALE", {
    rootOrder: 4,
    branchLabel: "Johnwesely Family",
  });
  addParents(bhaskar, johnwesely, sunandhamma);
  addSpouse("rel-bhaskar-shakunthala", bhaskar, shakunthala);
  addParents(addPerson("gen5-bond", "Abhilash (Bond)", "UNKNOWN", { branchLabel: "Johnwesely Family" }), bhaskar, shakunthala);
  addParents(addPerson("gen5-johnson", "Dhanush (Johnson)", "UNKNOWN", { branchLabel: "Johnwesely Family" }), bhaskar, shakunthala);

  const sudhakar = addPerson("gen4-sudhakar", "Sudhakar (Ramanna)", "MALE", {
    rootOrder: 5,
    branchLabel: "Johnwesely Family",
  });
  const indra = addPerson("gen4-indra", "Indra", "FEMALE", {
    rootOrder: 6,
    branchLabel: "Johnwesely Family",
  });
  addParents(sudhakar, johnwesely, sunandhamma);
  addSpouse("rel-sudhakar-indra", sudhakar, indra);

  const sathyammaG4 = addPerson("gen4-sathyamma", "Sathyamma", "FEMALE", {
    rootOrder: 7,
    branchLabel: "Johnwesely Family",
  });
  const narsimlu = addPerson("gen4-narsimlu", "Narsimlu", "MALE", {
    rootOrder: 8,
    branchLabel: "Johnwesely Family",
  });
  addParents(sathyammaG4, johnwesely, sunandhamma);
  addSpouse("rel-sathyamma-narsimlu", sathyammaG4, narsimlu);
  addParents(
    addPerson("gen5-srujan-raj", "Srujan Raj", "UNKNOWN", {
      rootOrder: 1,
      branchLabel: "Johnwesely Family",
    }),
    sathyammaG4,
    narsimlu
  );
  addParents(
    addPerson("gen5-pruthvi-raj", "Pruthvi Raj", "UNKNOWN", {
      rootOrder: 2,
      branchLabel: "Johnwesely Family",
    }),
    sathyammaG4,
    narsimlu
  );

  // =========================================================
  // 2. PRAKASHAM FAMILY
  // =========================================================
  const premilamma = addPerson("gen3-premilamma", "Premilamma", "FEMALE", {
    rootOrder: 11,
    branchLabel: "Prakasham Family",
  });
  addSpouse("rel-prakasham-premilamma", prakasham, premilamma);

  const anilKumar = addPerson("gen4-anil-kumar", "Anil Kumar", "MALE", {
    rootOrder: 1,
    branchLabel: "Prakasham Family",
  });
  const indira = addPerson("gen4-indira", "Indira", "FEMALE", {
    rootOrder: 2,
    branchLabel: "Prakasham Family",
  });
  addParents(anilKumar, prakasham, premilamma);
  addSpouse("rel-anil-indira", anilKumar, indira);
  addParents(
    addPerson("gen5-moon", "Moon", "UNKNOWN", {
      rootOrder: 1,
      branchLabel: "Prakasham Family",
    }),
    anilKumar,
    indira
  );
  addParents(
    addPerson("gen5-garden", "Garden", "UNKNOWN", {
      rootOrder: 2,
      branchLabel: "Prakasham Family",
    }),
    anilKumar,
    indira
  );

  const sunderRaj = addPerson("gen4-sunder-raj", "Sunder Raj (Anandam)", "MALE", {
    rootOrder: 3,
    branchLabel: "Prakasham Family",
  });
  const prabhavathi = addPerson("gen4-prabhavathi", "Prabhavathi", "FEMALE", {
    rootOrder: 4,
    branchLabel: "Prakasham Family",
  });
  addParents(sunderRaj, prakasham, premilamma);
  addSpouse("rel-sunder-prabhavathi", sunderRaj, prabhavathi);
  addParents(addPerson("gen5-lucky", "Lucky", "UNKNOWN", { branchLabel: "Prakasham Family" }), sunderRaj, prabhavathi);

  const prashant = addPerson("gen4-prashant", "Prashant", "MALE", {
    rootOrder: 5,
    branchLabel: "Prakasham Family",
  });
  const sravanthi = addPerson("gen4-sravanthi", "Sravanthi", "FEMALE", {
    rootOrder: 6,
    branchLabel: "Prakasham Family",
  });
  addParents(prashant, prakasham, premilamma);
  addSpouse("rel-prashant-sravanthi", prashant, sravanthi);

  const ajayKumar = addPerson("gen4-ajay-kumar", "Ajay Kumar", "MALE", {
    rootOrder: 7,
    branchLabel: "Prakasham Family",
  });
  const vasantha = addPerson("gen4-vasantha", "Vasantha", "FEMALE", {
    rootOrder: 8,
    branchLabel: "Prakasham Family",
  });
  addParents(ajayKumar, prakasham, premilamma);
  addSpouse("rel-ajay-vasantha", ajayKumar, vasantha);
  addParents(addPerson("gen5-anirudh", "Anirudh (Joy)", "UNKNOWN", { branchLabel: "Prakasham Family" }), ajayKumar, vasantha);
  addParents(addPerson("gen5-anurima", "Anurima (Anu)", "UNKNOWN", { branchLabel: "Prakasham Family" }), ajayKumar, vasantha);

  // =========================================================
  // 3. SULOCHANA FAMILY
  // =========================================================
  const lazar = addPerson("gen3-lazar", "Lazar", "MALE", {
    rootOrder: 12,
    branchLabel: "Sulochana Family",
  });
  addSpouse("rel-sulochana-lazar", sulochana, lazar);

  const pinky = addPerson("gen4-pinky", "Pinky", "FEMALE", {
    rootOrder: 1,
    branchLabel: "Sulochana Family",
  });
  const arvind = addPerson("gen4-arvind", "Arvind", "MALE", {
    rootOrder: 2,
    branchLabel: "Sulochana Family",
  });
  addParents(pinky, sulochana, lazar);
  addSpouse("rel-pinky-arvind", pinky, arvind);
  addParents(addPerson("gen5-cherry", "Cherry", "UNKNOWN", { branchLabel: "Sulochana Family" }), pinky, arvind);

  const sweety = addPerson("gen4-sweety", "Sweety", "FEMALE", {
    rootOrder: 3,
    branchLabel: "Sulochana Family",
  });
  const prem = addPerson("gen4-prem", "Prem", "MALE", {
    rootOrder: 4,
    branchLabel: "Sulochana Family",
  });
  addParents(sweety, sulochana, lazar);
  addSpouse("rel-sweety-prem", sweety, prem);

  const amulu = addPerson("gen4-amulu", "Amulu", "FEMALE", {
    rootOrder: 5,
    branchLabel: "Sulochana Family",
  });
  const sumit = addPerson("gen4-sumit", "Sumit", "MALE", {
    rootOrder: 6,
    branchLabel: "Sulochana Family",
  });
  addParents(amulu, sulochana, lazar);
  addSpouse("rel-amulu-sumit", amulu, sumit);
  addParents(addPerson("gen5-jason", "Jason", "UNKNOWN", { branchLabel: "Sulochana Family" }), amulu, sumit);
  addParents(addPerson("gen5-jessinia", "Jessinia", "UNKNOWN", { branchLabel: "Sulochana Family" }), amulu, sumit);

  // =========================================================
  // 4. SUVARNA FAMILY
  // =========================================================
  const ananthKumar = addPerson("gen3-ananth-kumar", "Ananth Kumar", "MALE", {
    rootOrder: 13,
    branchLabel: "Suvarna Family",
  });
  addSpouse("rel-suvarna-ananth", suvarna, ananthKumar);

  const mummy = addPerson("gen4-mummy", "Mummy", "UNKNOWN", {
    rootOrder: 1,
    branchLabel: "Suvarna Family",
  });
  const baby = addPerson("gen4-baby", "Baby", "UNKNOWN", {
    rootOrder: 2,
    branchLabel: "Suvarna Family",
  });
  const laddu = addPerson("gen4-laddu", "Laddu", "UNKNOWN", {
    rootOrder: 3,
    branchLabel: "Suvarna Family",
  });
  addParents(mummy, suvarna, ananthKumar);
  addParents(baby, suvarna, ananthKumar);
  addParents(laddu, suvarna, ananthKumar);

  const blessy = addPerson("gen5-blessy", "Blessy", "UNKNOWN", {
    branchLabel: "Suvarna Family",
  });
  addParents(blessy, laddu);

  // Assign "Mekala" surname to:
  //   1. Root ancestors (Lachamaiah & Shivamma)
  //   2. All children born to a Mekala father (sons and daughters, including married daughters)
  //   3. Wives who married Mekala sons
  // Husbands of Mekala daughters and those daughters' children/descendants do NOT get "Mekala";
  // they keep their husband's surname (or blank "" until updated via Edit Name / Photo).
  const personById = new Map(people.map((p) => [p.id, p]));
  const childrenByParent = new Map<string, string[]>();
  const spousesById = new Map<string, string[]>();
  for (const r of relationships) {
    if (r.type === "PARENT_CHILD") {
      const list = childrenByParent.get(r.fromPersonId) ?? [];
      list.push(r.toPersonId);
      childrenByParent.set(r.fromPersonId, list);
    } else if (r.type === "SPOUSE") {
      const a = spousesById.get(r.fromPersonId) ?? [];
      a.push(r.toPersonId);
      spousesById.set(r.fromPersonId, a);
      const b = spousesById.get(r.toPersonId) ?? [];
      b.push(r.fromPersonId);
      spousesById.set(r.toPersonId, b);
    }
  }
  const mekalaIds = new Set<string>();
  const seen = new Set<string>();
  const queue = people.filter((p) => p.isRootAncestor).map((p) => p.id);
  for (const id of queue) {
    mekalaIds.add(id);
    seen.add(id);
  }
  while (queue.length > 0) {
    const id = queue.shift()!;
    const rec = personById.get(id);
    if (!rec) continue;
    const canPassSurname = rec.isRootAncestor || rec.gender !== "FEMALE";
    if (!canPassSurname) continue;
    for (const cid of childrenByParent.get(id) ?? []) {
      if (seen.has(cid)) continue;
      seen.add(cid);
      const child = personById.get(cid);
      if (!child) continue;
      mekalaIds.add(cid);
      if (child.gender !== "FEMALE") {
        queue.push(cid);
      }
    }
  }
  // Include wives who married Mekala sons
  for (const id of Array.from(mekalaIds)) {
    const rec = personById.get(id);
    if (!rec || rec.gender === "FEMALE") continue;
    for (const sid of spousesById.get(id) ?? []) {
      const sp = personById.get(sid);
      if (sp && sp.gender === "FEMALE") {
        mekalaIds.add(sid);
      }
    }
  }
  for (const p of people) {
    p.lastName = mekalaIds.has(p.id) ? "Mekala" : "";
  }

  // Known husband/children family surnames (Sathyamma herself stays "Mekala")
  const gudiseIds = new Set([
    "gen4-narsimlu",
    "gen5-srujan-raj",
    "gen5-pruthvi-raj",
  ]);
  for (const p of people) {
    if (gudiseIds.has(p.id)) {
      p.lastName = "Gudise";
    }
  }

  return { people, relationships };
}

const BALAPPA_DIWAKAR_MIGRATION_ID = "balappa-diwakar-family-v1";
const BALAPPA_RATNAMMA_SWAROOPA_MIGRATION_ID = "balappa-ratnamma-swaroopa-v1";
const DIWAKAR_FAMILY_DETAILS_MIGRATION_ID = "diwakar-family-details-v1";
const MEKALA_DAUGHTERS_SURNAME_MIGRATION_ID = "mekala-daughters-surname-v1";
const SRUJAN_PRUTHVI_ORDER_MIGRATION_ID = "order-srujan-before-pruthvi-v2";
const MOON_GARDEN_ORDER_MIGRATION_ID = "order-moon-before-garden-v1";

function buildDiwakarGrandchildrenAddition(): {
  people: PersonRecord[];
  relationships: RelationshipRecord[];
} {
  const people: PersonRecord[] = [
    makeSeedPerson({
      id: "gen5-balappa-abigail-kenisha",
      firstName: "Abigail Kenisha",
      lastName: "",
      displayName: "Abigail Kenisha",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 1,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen5-balappa-ivan-johanna",
      firstName: "Ivan Johanna",
      lastName: "",
      displayName: "Ivan Johanna",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 2,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen5-balappa-kaavika",
      firstName: "Kaavika",
      lastName: "",
      displayName: "Kaavika",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 1,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen5-balappa-sowmitha",
      firstName: "Sowmitha",
      lastName: "",
      displayName: "Sowmitha",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 2,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen5-balappa-divyanshi",
      firstName: "Divyanshi",
      lastName: "",
      displayName: "Divyanshi",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 1,
      branchLabel: "Balappa Branch",
    }),
  ];

  const relationships: RelationshipRecord[] = [
    makeSeedRelationship(
      "rel-pc-gen4-balappa-kiriti-gen5-balappa-abigail-kenisha",
      "PARENT_CHILD",
      "gen4-balappa-kiriti",
      "gen5-balappa-abigail-kenisha"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-kiriti-husband-gen5-balappa-abigail-kenisha",
      "PARENT_CHILD",
      "gen4-balappa-kiriti-husband",
      "gen5-balappa-abigail-kenisha"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-kiriti-gen5-balappa-ivan-johanna",
      "PARENT_CHILD",
      "gen4-balappa-kiriti",
      "gen5-balappa-ivan-johanna"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-kiriti-husband-gen5-balappa-ivan-johanna",
      "PARENT_CHILD",
      "gen4-balappa-kiriti-husband",
      "gen5-balappa-ivan-johanna"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-keerthi-gen5-balappa-kaavika",
      "PARENT_CHILD",
      "gen4-balappa-keerthi",
      "gen5-balappa-kaavika"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-keerthi-husband-gen5-balappa-kaavika",
      "PARENT_CHILD",
      "gen4-balappa-keerthi-husband",
      "gen5-balappa-kaavika"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-keerthi-gen5-balappa-sowmitha",
      "PARENT_CHILD",
      "gen4-balappa-keerthi",
      "gen5-balappa-sowmitha"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-keerthi-husband-gen5-balappa-sowmitha",
      "PARENT_CHILD",
      "gen4-balappa-keerthi-husband",
      "gen5-balappa-sowmitha"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-pinky-gen5-balappa-divyanshi",
      "PARENT_CHILD",
      "gen4-balappa-pinky",
      "gen5-balappa-divyanshi"
    ),
    makeSeedRelationship(
      "rel-pc-gen4-balappa-pinky-husband-gen5-balappa-divyanshi",
      "PARENT_CHILD",
      "gen4-balappa-pinky-husband",
      "gen5-balappa-divyanshi"
    ),
  ];

  return { people, relationships };
}

function buildBalappaFamilyAddition(): {
  people: PersonRecord[];
  relationships: RelationshipRecord[];
} {
  const people: PersonRecord[] = [
    makeSeedPerson({
      id: "gen2-ratnamma",
      firstName: "Ratnamma",
      lastName: "Mekala",
      displayName: "Ratnamma",
      gender: "FEMALE",
      isLiving: false,
      rootOrder: 6,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen3-balappa-diwakar",
      firstName: "Diwakar",
      lastName: "Mekala",
      displayName: "Diwakar",
      gender: "MALE",
      isLiving: true,
      rootOrder: 1,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen3-balappa-varamma",
      firstName: "Varamma",
      lastName: "Mekala",
      displayName: "Varamma",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 2,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen3-balappa-sulochana",
      firstName: "Swaroopa",
      lastName: "Mekala",
      displayName: "Swaroopa",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 3,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-kiriti",
      firstName: "Ratna Kireeti",
      lastName: "",
      displayName: "Ratna Kireeti",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 1,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-kiriti-husband",
      firstName: "Kiran Kumar",
      lastName: "",
      displayName: "Kiran Kumar",
      gender: "MALE",
      isLiving: true,
      rootOrder: 2,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-keerthi",
      firstName: "Swarna Sri Keerthi",
      lastName: "",
      displayName: "Swarna Sri Keerthi",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 3,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-keerthi-husband",
      firstName: "Laxman Muthu",
      lastName: "",
      displayName: "Laxman Muthu",
      gender: "MALE",
      isLiving: true,
      rootOrder: 4,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-pinky",
      firstName: "Divya Kiranmai (Pinky)",
      lastName: "",
      displayName: "Divya Kiranmai (Pinky)",
      gender: "FEMALE",
      isLiving: true,
      rootOrder: 5,
      branchLabel: "Balappa Branch",
    }),
    makeSeedPerson({
      id: "gen4-balappa-pinky-husband",
      firstName: "Tejash",
      lastName: "",
      displayName: "Tejash",
      gender: "MALE",
      isLiving: true,
      rootOrder: 6,
      branchLabel: "Balappa Branch",
    }),
  ];

  const relationships: RelationshipRecord[] = [
    makeSeedRelationship(
      "rel-balappa-ratnamma",
      "SPOUSE",
      "gen2-balappa",
      "gen2-ratnamma"
    ),
    makeSeedRelationship(
      "rel-pc-gen2-balappa-gen3-balappa-diwakar",
      "PARENT_CHILD",
      "gen2-balappa",
      "gen3-balappa-diwakar"
    ),
    makeSeedRelationship(
      "rel-pc-gen2-ratnamma-gen3-balappa-diwakar",
      "PARENT_CHILD",
      "gen2-ratnamma",
      "gen3-balappa-diwakar"
    ),
    makeSeedRelationship(
      "rel-pc-gen2-balappa-gen3-balappa-varamma",
      "PARENT_CHILD",
      "gen2-balappa",
      "gen3-balappa-varamma"
    ),
    makeSeedRelationship(
      "rel-pc-gen2-ratnamma-gen3-balappa-varamma",
      "PARENT_CHILD",
      "gen2-ratnamma",
      "gen3-balappa-varamma"
    ),
    makeSeedRelationship(
      "rel-balappa-diwakar-sulochana",
      "SPOUSE",
      "gen3-balappa-diwakar",
      "gen3-balappa-sulochana"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-diwakar-gen4-balappa-kiriti",
      "PARENT_CHILD",
      "gen3-balappa-diwakar",
      "gen4-balappa-kiriti"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-sulochana-gen4-balappa-kiriti",
      "PARENT_CHILD",
      "gen3-balappa-sulochana",
      "gen4-balappa-kiriti"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-diwakar-gen4-balappa-keerthi",
      "PARENT_CHILD",
      "gen3-balappa-diwakar",
      "gen4-balappa-keerthi"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-sulochana-gen4-balappa-keerthi",
      "PARENT_CHILD",
      "gen3-balappa-sulochana",
      "gen4-balappa-keerthi"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-diwakar-gen4-balappa-pinky",
      "PARENT_CHILD",
      "gen3-balappa-diwakar",
      "gen4-balappa-pinky"
    ),
    makeSeedRelationship(
      "rel-pc-gen3-balappa-sulochana-gen4-balappa-pinky",
      "PARENT_CHILD",
      "gen3-balappa-sulochana",
      "gen4-balappa-pinky"
    ),
    makeSeedRelationship(
      "rel-balappa-kiriti-husband",
      "SPOUSE",
      "gen4-balappa-kiriti",
      "gen4-balappa-kiriti-husband"
    ),
    makeSeedRelationship(
      "rel-balappa-keerthi-husband",
      "SPOUSE",
      "gen4-balappa-keerthi",
      "gen4-balappa-keerthi-husband"
    ),
    makeSeedRelationship(
      "rel-balappa-pinky-husband",
      "SPOUSE",
      "gen4-balappa-pinky",
      "gen4-balappa-pinky-husband"
    ),
  ];

  const grandkids = buildDiwakarGrandchildrenAddition();
  people.push(...grandkids.people);
  relationships.push(...grandkids.relationships);

  return { people, relationships };
}

export async function createInitialStore(): Promise<FamilyTreeStore> {
  const adminEmail = (process.env.ADMIN_EMAIL || "mekalafamily000@gmail.com")
    .trim()
    .toLowerCase();
  const adminName = process.env.ADMIN_NAME?.trim() || "Mekala Abhilash";
  const adminPassword = process.env.ADMIN_PASSWORD?.trim() || "ChangeMeStrongPassword123!";
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const ts = nowIso();
  const { people, relationships } = buildMekalaFamilySeed();

  return {
    version: 2,
    appliedMigrations: [
      BALAPPA_DIWAKAR_MIGRATION_ID,
      BALAPPA_RATNAMMA_SWAROOPA_MIGRATION_ID,
      DIWAKAR_FAMILY_DETAILS_MIGRATION_ID,
      MEKALA_DAUGHTERS_SURNAME_MIGRATION_ID,
      SRUJAN_PRUTHVI_ORDER_MIGRATION_ID,
      MOON_GARDEN_ORDER_MIGRATION_ID,
    ],
    adminUsers: [
      {
        id: "admin-primary",
        email: adminEmail,
        name: adminName,
        passwordHash,
        role: "ADMIN",
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    people,
    relationships,
    pendingChanges: [],
    auditLogs: [],
  };
}

// Serialized async mutex so concurrent requests never overwrite one another's changes
const globalForLock = globalThis as unknown as {
  __mekalaStoreQueue?: Promise<unknown>;
  __mekalaMemoryStore?: FamilyTreeStore;
};

function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalForLock.__mekalaStoreQueue ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  globalForLock.__mekalaStoreQueue = next;
  return next;
}

async function writeStoreAtomic(filePath: string, store: FamilyTreeStore): Promise<void> {
  globalForLock.__mekalaMemoryStore = store;
  if (getRedisRestConfig()) {
    await writeStoreToRedis(store);
    return;
  }
  try {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    await writeFile(tempPath, JSON.stringify(store, null, 2), "utf8");
    await rename(tempPath, filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      console.warn(`Filesystem (${filePath}) is not writable (${code}); using in-memory store.`);
      return;
    }
    throw err;
  }
}

function findSiblingPairByIdOrName(
  store: FamilyTreeStore,
  firstId: string,
  secondId: string,
  firstNameKey: string,
  secondNameKey: string,
  preferredSurname?: string
): { first?: PersonRecord; second?: PersonRecord } {
  const byIdFirst = store.people.find((p) => p.id === firstId);
  const byIdSecond = store.people.find((p) => p.id === secondId);
  if (byIdFirst && byIdSecond) {
    return { first: byIdFirst, second: byIdSecond };
  }

  const isNameMatch = (p: PersonRecord, target: string) => {
    const d = (p.displayName || "").trim().toLowerCase().replace(/\s+/g, " ");
    const f = (p.firstName || "").trim().toLowerCase().replace(/\s+/g, " ");
    return d === target || f === target;
  };
  const firstCandidates = store.people.filter((p) => isNameMatch(p, firstNameKey));
  const secondCandidates = store.people.filter((p) => isNameMatch(p, secondNameKey));
  for (const a of firstCandidates) {
    const aParents = new Set(
      store.relationships
        .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === a.id)
        .map((r) => r.fromPersonId)
    );
    for (const b of secondCandidates) {
      const sharesParent = store.relationships.some(
        (r) => r.type === "PARENT_CHILD" && r.toPersonId === b.id && aParents.has(r.fromPersonId)
      );
      const matchesSurname =
        Boolean(preferredSurname) &&
        a.lastName.toLowerCase() === preferredSurname &&
        b.lastName.toLowerCase() === preferredSurname;
      if (sharesParent || matchesSurname) {
        return { first: a, second: b };
      }
    }
  }
  return {
    first: byIdFirst ?? firstCandidates[0],
    second: byIdSecond ?? secondCandidates[0],
  };
}

function applyNonDestructiveMigrations(store: FamilyTreeStore): boolean {
  let changed = false;
  const migrations = store.appliedMigrations ? [...store.appliedMigrations] : [];

  // Keep Srujan Raj before Pruthvi Raj (works even if either was recreated with a new ID).
  if (!migrations.includes(SRUJAN_PRUTHVI_ORDER_MIGRATION_ID)) {
    const { first: srujan, second: pruthvi } = findSiblingPairByIdOrName(
      store,
      "gen5-srujan-raj",
      "gen5-pruthvi-raj",
      "srujan raj",
      "pruthvi raj",
      "gudise"
    );
    if (srujan && pruthvi) {
      srujan.rootOrder = 1;
      pruthvi.rootOrder = 2;
      migrations.push(SRUJAN_PRUTHVI_ORDER_MIGRATION_ID);
      changed = true;
    }
  }

  // Keep Moon before Garden (works even if either was recreated with a new ID).
  if (!migrations.includes(MOON_GARDEN_ORDER_MIGRATION_ID)) {
    const { first: moon, second: garden } = findSiblingPairByIdOrName(
      store,
      "gen5-moon",
      "gen5-garden",
      "moon",
      "garden"
    );
    if (moon && garden) {
      moon.rootOrder = 1;
      garden.rootOrder = 2;
      migrations.push(MOON_GARDEN_ORDER_MIGRATION_ID);
      changed = true;
    }
  }

  // One-time non-destructive addition of Balappa -> Diwakar & Varamma, Diwakar + Sulochana -> Kiriti, Keerthi, Pinky & husbands.
  // Recorded in appliedMigrations so any future edits/renames/deletes by the user are permanently preserved.
  if (
    !migrations.includes(BALAPPA_DIWAKAR_MIGRATION_ID) &&
    store.people.some((p) => p.id === "gen2-balappa")
  ) {
    const addition = buildBalappaFamilyAddition();
    const existingPeopleIds = new Set(store.people.map((p) => p.id));
    for (const person of addition.people) {
      if (!existingPeopleIds.has(person.id)) {
        store.people.push(person);
        existingPeopleIds.add(person.id);
      }
    }
    const existingRelIds = new Set(store.relationships.map((r) => r.id));
    for (const rel of addition.relationships) {
      if (
        !existingRelIds.has(rel.id) &&
        existingPeopleIds.has(rel.fromPersonId) &&
        existingPeopleIds.has(rel.toPersonId)
      ) {
        store.relationships.push(rel);
        existingRelIds.add(rel.id);
      }
    }
    migrations.push(BALAPPA_DIWAKAR_MIGRATION_ID);
    changed = true;
  }

  // One-time non-destructive update: Balappa + Ratnamma, and Diwakar's wife Sulochana -> Swaroopa.
  if (
    !migrations.includes(BALAPPA_RATNAMMA_SWAROOPA_MIGRATION_ID) &&
    store.people.some((p) => p.id === "gen2-balappa")
  ) {
    if (!store.people.some((p) => p.id === "gen2-ratnamma")) {
      store.people.push(
        makeSeedPerson({
          id: "gen2-ratnamma",
          firstName: "Ratnamma",
          lastName: "Mekala",
          displayName: "Ratnamma",
          gender: "FEMALE",
          isLiving: false,
          rootOrder: 6,
          branchLabel: "Balappa Branch",
        })
      );
    }

    const existingRelIds = new Set(store.relationships.map((r) => r.id));
    const hasSpousePair = store.relationships.some(
      (r) =>
        r.type === "SPOUSE" &&
        ((r.fromPersonId === "gen2-balappa" && r.toPersonId === "gen2-ratnamma") ||
          (r.fromPersonId === "gen2-ratnamma" && r.toPersonId === "gen2-balappa"))
    );
    if (!hasSpousePair && !existingRelIds.has("rel-balappa-ratnamma")) {
      store.relationships.push(
        makeSeedRelationship("rel-balappa-ratnamma", "SPOUSE", "gen2-balappa", "gen2-ratnamma")
      );
      existingRelIds.add("rel-balappa-ratnamma");
    }

    const diwakar = store.people.find((p) => p.id === "gen3-balappa-diwakar");
    const varamma = store.people.find((p) => p.id === "gen3-balappa-varamma");
    for (const child of [diwakar, varamma]) {
      if (!child) continue;
      const relId = `rel-pc-gen2-ratnamma-${child.id}`;
      const alreadyLinked = store.relationships.some(
        (r) =>
          r.type === "PARENT_CHILD" &&
          r.fromPersonId === "gen2-ratnamma" &&
          r.toPersonId === child.id
      );
      if (!alreadyLinked && !existingRelIds.has(relId)) {
        store.relationships.push(
          makeSeedRelationship(relId, "PARENT_CHILD", "gen2-ratnamma", child.id)
        );
        existingRelIds.add(relId);
      }
    }

    // Rename Diwakar's wife from Sulochana -> Swaroopa (never touches Ramappa branch gen3-sulochana!)
    const diwakarWife =
      store.people.find((p) => p.id === "gen3-balappa-sulochana") ??
      store.people.find((p) => {
        if (!diwakar) return false;
        const isSpouseOfDiwakar = store.relationships.some(
          (r) =>
            r.type === "SPOUSE" &&
            ((r.fromPersonId === diwakar.id && r.toPersonId === p.id) ||
              (r.toPersonId === diwakar.id && r.fromPersonId === p.id))
        );
        return isSpouseOfDiwakar && p.displayName.trim().toLowerCase() === "sulochana";
      });
    if (diwakarWife && diwakarWife.id !== "gen3-sulochana") {
      diwakarWife.firstName = "Swaroopa";
      diwakarWife.displayName = "Swaroopa";
      diwakarWife.normalizedKey = makeNormalizedKey("Swaroopa");
      diwakarWife.updatedAt = nowIso();
    }

    migrations.push(BALAPPA_RATNAMMA_SWAROOPA_MIGRATION_ID);
    changed = true;
  }

  // One-time non-destructive update: rename Diwakar & Swaroopa's 3 daughters + husbands and add their 5 daughters.
  if (
    !migrations.includes(DIWAKAR_FAMILY_DETAILS_MIGRATION_ID) &&
    store.people.some((p) => p.id === "gen4-balappa-kiriti")
  ) {
    const renameById: Array<{ id: string; name: string }> = [
      { id: "gen4-balappa-kiriti", name: "Ratna Kireeti" },
      { id: "gen4-balappa-kiriti-husband", name: "Kiran Kumar" },
      { id: "gen4-balappa-keerthi", name: "Swarna Sri Keerthi" },
      { id: "gen4-balappa-keerthi-husband", name: "Laxman Muthu" },
      { id: "gen4-balappa-pinky", name: "Divya Kiranmai (Pinky)" },
      { id: "gen4-balappa-pinky-husband", name: "Tejash" },
    ];
    const ts = nowIso();
    for (const item of renameById) {
      const rec = store.people.find((p) => p.id === item.id);
      if (rec) {
        rec.firstName = item.name;
        rec.displayName = item.name;
        rec.normalizedKey = makeNormalizedKey(item.name);
        rec.updatedAt = ts;
      }
    }

    const grandkids = buildDiwakarGrandchildrenAddition();
    const existingPeopleIds = new Set(store.people.map((p) => p.id));
    for (const child of grandkids.people) {
      if (!existingPeopleIds.has(child.id)) {
        store.people.push(child);
        existingPeopleIds.add(child.id);
      }
    }
    const existingRelIds = new Set(store.relationships.map((r) => r.id));
    for (const rel of grandkids.relationships) {
      if (
        !existingRelIds.has(rel.id) &&
        existingPeopleIds.has(rel.fromPersonId) &&
        existingPeopleIds.has(rel.toPersonId)
      ) {
        store.relationships.push(rel);
        existingRelIds.add(rel.id);
      }
    }

    migrations.push(DIWAKAR_FAMILY_DETAILS_MIGRATION_ID);
    changed = true;
  }

  // One-time non-destructive surname update:
  // Mekala daughters keep the "Mekala" surname; their husbands and children keep the husband's surname (or blank "").
  if (!migrations.includes(MEKALA_DAUGHTERS_SURNAME_MIGRATION_ID)) {
    const personById = new Map(store.people.map((p) => [p.id, p]));
    const childrenByParent = new Map<string, string[]>();
    for (const r of store.relationships) {
      if (r.type === "PARENT_CHILD") {
        const list = childrenByParent.get(r.fromPersonId) ?? [];
        list.push(r.toPersonId);
        childrenByParent.set(r.fromPersonId, list);
      }
    }

    const seen = new Set<string>();
    const queue = store.people.filter((p) => p.isRootAncestor).map((p) => p.id);
    for (const id of queue) seen.add(id);

    const ts = nowIso();
    while (queue.length > 0) {
      const id = queue.shift()!;
      const rec = personById.get(id);
      if (!rec) continue;
      const canPassSurname = rec.isRootAncestor || rec.gender !== "FEMALE";
      if (!canPassSurname) continue;
      for (const cid of childrenByParent.get(id) ?? []) {
        if (seen.has(cid)) continue;
        seen.add(cid);
        const child = personById.get(cid);
        if (!child) continue;
        if (child.gender === "FEMALE") {
          if (child.lastName !== "Mekala") {
            child.lastName = "Mekala";
            child.updatedAt = ts;
          }
        } else {
          queue.push(cid);
        }
      }
    }

    // Ensure known married Mekala daughters carry "Mekala" even if parent link was altered
    for (const daughterId of [
      "gen3-suvarna",
      "gen3-sulochana",
      "gen4-sathyamma",
      "gen4-balappa-kiriti",
      "gen4-balappa-keerthi",
      "gen4-balappa-pinky",
    ]) {
      const daughter = personById.get(daughterId);
      if (daughter && daughter.lastName !== "Mekala") {
        daughter.lastName = "Mekala";
        daughter.updatedAt = ts;
      }
    }

    migrations.push(MEKALA_DAUGHTERS_SURNAME_MIGRATION_ID);
    changed = true;
  }

  if (changed) {
    store.appliedMigrations = migrations;
  }

  return changed;
}

async function readOrInitStore(): Promise<FamilyTreeStore> {
  if (getRedisRestConfig()) {
    const existing = await readStoreFromRedis();
    if (existing) {
      if (applyNonDestructiveMigrations(existing)) {
        await writeStoreToRedis(existing);
      }
      globalForLock.__mekalaMemoryStore = existing;
      return existing;
    }
    const initial = await createInitialStore();
    await writeStoreToRedis(initial);
    globalForLock.__mekalaMemoryStore = initial;
    return initial;
  }

  const filePath = getStoreFilePath();
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (isValidStoreShape(parsed)) {
      if (applyNonDestructiveMigrations(parsed)) {
        await writeStoreAtomic(filePath, parsed);
      }
      globalForLock.__mekalaMemoryStore = parsed;
      return parsed;
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code && code !== "ENOENT") {
      console.error("Failed to read JSON store, falling back:", err);
    }
  }

  if (globalForLock.__mekalaMemoryStore) {
    if (applyNonDestructiveMigrations(globalForLock.__mekalaMemoryStore)) {
      await writeStoreAtomic(filePath, globalForLock.__mekalaMemoryStore);
    }
    return globalForLock.__mekalaMemoryStore;
  }

  const initial = await createInitialStore();
  await writeStoreAtomic(filePath, initial);
  return initial;
}

export async function readStore(): Promise<FamilyTreeStore> {
  return runExclusive(async () => readOrInitStore());
}

/**
 * Runs a read-modify-write mutation atomically under the serialized lock.
 * Return `{ result, save: true }` to persist updates, or `{ result, save: false }` to abort cleanly.
 */
export async function mutateStore<T>(
  mutator: (store: FamilyTreeStore) => Promise<{ result: T; save?: boolean }> | { result: T; save?: boolean }
): Promise<T> {
  return runExclusive(async () => {
    const store = await readOrInitStore();
    const { result, save = true } = await mutator(store);
    if (save) {
      await writeStoreAtomic(getStoreFilePath(), store);
    }
    return result;
  });
}

export function stripPersonRecord(p: PersonRecord): PersonDTO {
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

export function stripRelationshipRecord(r: RelationshipRecord): RelationshipDTO {
  return {
    id: r.id,
    type: r.type,
    fromPersonId: r.fromPersonId,
    toPersonId: r.toPersonId,
    marriageYear: r.marriageYear,
    notes: r.notes,
  };
}
