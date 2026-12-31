import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { rm } from "node:fs/promises";
import {
  detectDuplicatePeople,
  validateRelationshipIntegrity,
  createChangeRequestSchema,
} from "../src/lib/validation";
import {
  computePersonEditDiff,
  resolveBranchPath,
} from "../src/lib/diff";
import { buildTreeResponse, computeGenerations, getPersonCardDimensions } from "../src/lib/tree";
import { formatPersonFullName, getInitials, getPersonNameParts } from "../src/lib/utils";
import { buildApprovalEmailContent } from "../src/lib/email";
import {
  createId,
  extractLocalUploadFilename,
  extractRedisPhotoId,
  getStorageStatus,
  getUploadedPhotoFromRedis,
  isValidPhotoId,
  mutateStore,
  readStore,
  saveUploadedPhotoToRedis,
} from "../src/lib/store";
import { POST as uploadPost } from "../src/app/api/uploads/route";
import { GET as uploadGet } from "../src/app/api/uploads/[id]/route";
import { processPendingDecision } from "../src/lib/applyChange";
import type { PersonDTO, RelationshipDTO } from "../src/lib/types";

const samplePeople: PersonDTO[] = [
  {
    id: "gen1-lachamaiah",
    firstName: "Lachamaiah",
    lastName: "Mekala",
    displayName: "Lachamaiah",
    alternateName: "లచ్చమయ్య",
    gender: "MALE",
    birthYear: 1920,
    birthDate: null,
    deathYear: 1995,
    deathDate: null,
    isLiving: false,
    photoUrl: null,
    location: null,
    occupation: null,
    bio: null,
    isRootAncestor: true,
    rootOrder: 1,
    generationOverride: 1,
    branchLabel: "Root Ancestors",
  },
  {
    id: "gen1-shivamma",
    firstName: "Shivamma",
    lastName: "Mekala",
    displayName: "Shivamma",
    alternateName: "శివమ్మ",
    gender: "FEMALE",
    birthYear: 1925,
    birthDate: null,
    deathYear: 2002,
    deathDate: null,
    isLiving: false,
    photoUrl: null,
    location: null,
    occupation: null,
    bio: null,
    isRootAncestor: true,
    rootOrder: 2,
    generationOverride: 1,
    branchLabel: "Root Ancestors",
  },
  {
    id: "gen2-ram",
    firstName: "Ramaiah",
    lastName: "Mekala",
    displayName: "Ramaiah Mekala",
    alternateName: null,
    gender: "MALE",
    birthYear: 1948,
    birthDate: null,
    deathYear: null,
    deathDate: null,
    isLiving: true,
    photoUrl: null,
    location: null,
    occupation: null,
    bio: null,
    isRootAncestor: false,
    rootOrder: null,
    generationOverride: null,
    branchLabel: "Eldest Branch",
  },
  {
    id: "gen2-ram-spouse",
    firstName: "Lakshmi",
    lastName: "Mekala",
    displayName: "Lakshmi Mekala",
    alternateName: null,
    gender: "FEMALE",
    birthYear: 1952,
    birthDate: null,
    deathYear: null,
    deathDate: null,
    isLiving: true,
    photoUrl: null,
    location: null,
    occupation: null,
    bio: null,
    isRootAncestor: false,
    rootOrder: null,
    generationOverride: null,
    branchLabel: "Eldest Branch",
  },
  {
    id: "gen3-srinivas",
    firstName: "Srinivas",
    lastName: "Mekala",
    displayName: "Srinivas Mekala",
    alternateName: null,
    gender: "MALE",
    birthYear: 1978,
    birthDate: null,
    deathYear: null,
    deathDate: null,
    isLiving: true,
    photoUrl: null,
    location: "Hyderabad",
    occupation: null,
    bio: null,
    isRootAncestor: false,
    rootOrder: null,
    generationOverride: null,
    branchLabel: "Eldest Branch",
  },
];

const sampleRelationships: RelationshipDTO[] = [
  { id: "r1", type: "SPOUSE", fromPersonId: "gen1-lachamaiah", toPersonId: "gen1-shivamma", marriageYear: 1942, notes: null },
  { id: "r2", type: "PARENT_CHILD", fromPersonId: "gen1-lachamaiah", toPersonId: "gen2-ram", marriageYear: null, notes: null },
  { id: "r3", type: "PARENT_CHILD", fromPersonId: "gen1-shivamma", toPersonId: "gen2-ram", marriageYear: null, notes: null },
  { id: "r4", type: "SPOUSE", fromPersonId: "gen2-ram", toPersonId: "gen2-ram-spouse", marriageYear: 1972, notes: null },
  { id: "r5", type: "PARENT_CHILD", fromPersonId: "gen2-ram", toPersonId: "gen3-srinivas", marriageYear: null, notes: null },
  { id: "r6", type: "PARENT_CHILD", fromPersonId: "gen2-ram-spouse", toPersonId: "gen3-srinivas", marriageYear: null, notes: null },
];

test("tree anchors Generation 1 strictly to Lachamaiah + Shivamma and centers rootFocus", () => {
  const gens = computeGenerations(samplePeople, sampleRelationships);
  assert.equal(gens.get("gen1-lachamaiah"), 1);
  assert.equal(gens.get("gen1-shivamma"), 1);
  assert.equal(gens.get("gen2-ram"), 2);
  assert.equal(gens.get("gen2-ram-spouse"), 2);
  assert.equal(gens.get("gen3-srinivas"), 3);

  const tree = buildTreeResponse(samplePeople, sampleRelationships);
  assert.deepEqual(tree.rootAncestorIds, ["gen1-lachamaiah", "gen1-shivamma"]);
  assert.equal(tree.stats.maxGeneration, 3);
  assert.equal(tree.rootFocus.x, 0);
  const lNode = tree.nodes.find((n) => n.id === "gen1-lachamaiah")!;
  const sNode = tree.nodes.find((n) => n.id === "gen1-shivamma")!;
  assert.equal(lNode.position.y, 0);
  assert.equal(sNode.position.y, 0);
});

test("branch path resolves cleanly back to Lachamaiah + Shivamma", () => {
  const branch = resolveBranchPath("gen3-srinivas", samplePeople, sampleRelationships);
  assert.ok(branch.includes("Lachamaiah + Shivamma"));
  assert.ok(branch.includes("Ramaiah Mekala"));
  assert.ok(branch.includes("Srinivas Mekala"));
});

test("detectDuplicatePeople flags exact name and branch collisions", () => {
  const warnings = detectDuplicatePeople(
    {
      displayName: "Srinivas Mekala",
      firstName: "Srinivas",
      lastName: "Mekala",
      birthYear: 1978,
      relatedParentIds: ["gen2-ram"],
    },
    samplePeople,
    sampleRelationships
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].severity, "high");
});

test("validateRelationshipIntegrity blocks cycles, self-links, duplicates, and invalid ages", () => {
  // Self relationship
  assert.equal(
    validateRelationshipIntegrity(
      { type: "SPOUSE", fromPersonId: "gen2-ram", toPersonId: "gen2-ram" },
      samplePeople,
      sampleRelationships
    ).valid,
    false
  );

  // Duplicate spouse
  assert.equal(
    validateRelationshipIntegrity(
      { type: "SPOUSE", fromPersonId: "gen1-shivamma", toPersonId: "gen1-lachamaiah" },
      samplePeople,
      sampleRelationships
    ).valid,
    false
  );

  // Ancestor cycle: grandchild as parent of root
  assert.equal(
    validateRelationshipIntegrity(
      { type: "PARENT_CHILD", fromPersonId: "gen3-srinivas", toPersonId: "gen1-lachamaiah" },
      samplePeople,
      sampleRelationships
    ).valid,
    false
  );

  // Spouse with existing ancestor
  assert.equal(
    validateRelationshipIntegrity(
      { type: "SPOUSE", fromPersonId: "gen1-lachamaiah", toPersonId: "gen3-srinivas" },
      samplePeople,
      sampleRelationships
    ).valid,
    false
  );

  // Valid sibling/child relationship
  assert.equal(
    validateRelationshipIntegrity(
      { type: "PARENT_CHILD", fromPersonId: "gen1-lachamaiah", toPersonId: "gen3-srinivas" },
      samplePeople,
      sampleRelationships
    ).valid,
    true
  );
});

test("computePersonEditDiff captures only changed fields", () => {
  const diffs = computePersonEditDiff(samplePeople[4], {
    location: "Secunderabad",
    occupation: "Engineer",
    birthYear: 1978, // unchanged
  });
  assert.equal(diffs.length, 2);
  assert.deepEqual(
    diffs.map((d) => d.field),
    ["location", "occupation"]
  );
});

test("schema rejects unsafe javascript: photo URLs", () => {
  const parsed = createChangeRequestSchema.safeParse({
    requestType: "ADD_PERSON",
    submitterName: "Test User",
    payload: {
      person: {
        firstName: "Safe",
        lastName: "Check",
        gender: "UNKNOWN",
        isLiving: true,
        photoUrl: "javascript:alert(1)",
      },
    },
  });
  assert.equal(parsed.success, false);
});

test("buildApprovalEmailContent includes submitter, branch, diffs, and escaped Approve/Reject links", () => {
  const email = buildApprovalEmailContent({
    requestId: "req-123",
    requestType: "EDIT_PERSON",
    submitterName: "Kiran <script>alert(1)</script>",
    submitterRelation: "Grandson",
    affectedBranch: "Lachamaiah + Shivamma → Ramaiah Mekala",
    diffSummary: [{ field: "location", label: "Location", before: "Hyderabad", after: "Warangal" }],
    rawApproveToken: "approve-tok-xyz",
    rawRejectToken: "reject-tok-abc",
    expiresAt: new Date("2027-01-05T00:00:00Z"),
  });

  assert.ok(email.html.includes("Grandson"));
  assert.ok(email.html.includes("Lachamaiah + Shivamma"));
  assert.ok(email.html.includes("Hyderabad"));
  assert.ok(email.html.includes("Warangal"));
  assert.ok(email.html.includes("review-action?token=approve-tok-xyz&amp;decision=approve"));
  assert.ok(email.html.includes("review-action?token=reject-tok-abc&amp;decision=reject"));
  assert.ok(!email.html.includes("<script>alert(1)</script>"));
});

test("JSON store keeps pending changes isolated, merges concurrent edits, and blocks double approval", async () => {
  const tmpFile = path.join(os.tmpdir(), `mekala-test-${Date.now()}.json`);
  const prevPath = process.env.DATA_STORE_PATH;
  process.env.DATA_STORE_PATH = tmpFile;

  try {
    const init = await readStore();
    assert.ok(init.people.some((p) => p.id === "gen1-lachamaiah" && p.isRootAncestor));
    assert.ok(init.people.some((p) => p.id === "gen1-shivamma" && p.isRootAncestor));
    assert.equal(init.people.length, 73);
    const treeCheck = buildTreeResponse(init.people, init.relationships);
    assert.equal(treeCheck.stats.maxGeneration, 5);
    assert.equal(treeCheck.rootFocus.x, 0);
    const srujanNode = treeCheck.nodes.find((n) => n.id === "gen5-srujan-raj")!;
    const pruthviNode = treeCheck.nodes.find((n) => n.id === "gen5-pruthvi-raj")!;
    assert.ok(
      srujanNode.position.x < pruthviNode.position.x,
      "Srujan Raj should appear to the left of Pruthvi Raj"
    );
    const moonNode = treeCheck.nodes.find((n) => n.id === "gen5-moon")!;
    const gardenNode = treeCheck.nodes.find((n) => n.id === "gen5-garden")!;
    assert.ok(
      moonNode.position.x < gardenNode.position.x,
      "Moon should appear to the left of Garden"
    );

    // Balappa + Ratnamma branch order, names, generations, and zero overlaps across entire tree
    const balappaNode = treeCheck.nodes.find((n) => n.id === "gen2-balappa")!;
    const ratnammaNode = treeCheck.nodes.find((n) => n.id === "gen2-ratnamma")!;
    const diwakarNode = treeCheck.nodes.find((n) => n.id === "gen3-balappa-diwakar")!;
    const varammaNode = treeCheck.nodes.find((n) => n.id === "gen3-balappa-varamma")!;
    const swaroopaNode = treeCheck.nodes.find((n) => n.id === "gen3-balappa-sulochana")!;
    const kiritiNode = treeCheck.nodes.find((n) => n.id === "gen4-balappa-kiriti")!;
    const keerthiNode = treeCheck.nodes.find((n) => n.id === "gen4-balappa-keerthi")!;
    const pinkyBNode = treeCheck.nodes.find((n) => n.id === "gen4-balappa-pinky")!;
    assert.ok(
      balappaNode && ratnammaNode && diwakarNode && varammaNode && swaroopaNode && kiritiNode && keerthiNode && pinkyBNode
    );
    assert.ok(balappaNode.position.x < ratnammaNode.position.x, "Balappa should appear left of Ratnamma");
    assert.equal((ratnammaNode.data as { generation: number }).generation, 2);
    assert.equal(init.people.find((p) => p.id === "gen2-ratnamma")?.lastName, "Mekala");
    assert.ok(diwakarNode.position.x < varammaNode.position.x, "Diwakar should appear before Varamma");
    assert.ok(kiritiNode.position.x < keerthiNode.position.x, "Kiriti should appear before Keerthi");
    assert.ok(keerthiNode.position.x < pinkyBNode.position.x, "Keerthi should appear before Pinky");
    assert.equal((diwakarNode.data as { generation: number }).generation, 3);
    assert.equal((kiritiNode.data as { generation: number }).generation, 4);
    assert.equal(init.people.find((p) => p.id === "gen3-balappa-diwakar")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen3-balappa-sulochana")?.displayName, "Swaroopa");
    assert.equal(init.people.find((p) => p.id === "gen3-balappa-sulochana")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen3-sulochana")?.displayName, "Sulochana");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-kiriti")?.displayName, "Ratna Kireeti");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-kiriti-husband")?.displayName, "Kiran Kumar");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-keerthi")?.displayName, "Swarna Sri Keerthi");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-keerthi-husband")?.displayName, "Laxman Muthu");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-pinky")?.displayName, "Divya Kiranmai (Pinky)");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-pinky-husband")?.displayName, "Tejash");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-kiriti")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-keerthi")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-pinky")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen4-balappa-kiriti-husband")?.lastName, "");
    assert.equal(init.people.find((p) => p.id === "gen5-balappa-abigail-kenisha")?.lastName, "");
    assert.equal(init.people.find((p) => p.id === "gen3-suvarna")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen3-ananth-kumar")?.lastName, "");
    assert.equal(init.people.find((p) => p.id === "gen3-sulochana")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen3-lazar")?.lastName, "");
    assert.equal(init.people.find((p) => p.id === "gen4-sathyamma")?.lastName, "Mekala");
    assert.equal(init.people.find((p) => p.id === "gen4-narsimlu")?.lastName, "Gudise");
    assert.equal(init.people.find((p) => p.id === "gen5-srujan-raj")?.lastName, "Gudise");
    assert.equal(init.people.find((p) => p.id === "gen5-pruthvi-raj")?.lastName, "Gudise");

    const abigailNode = treeCheck.nodes.find((n) => n.id === "gen5-balappa-abigail-kenisha")!;
    const ivanNode = treeCheck.nodes.find((n) => n.id === "gen5-balappa-ivan-johanna")!;
    const kaavikaNode = treeCheck.nodes.find((n) => n.id === "gen5-balappa-kaavika")!;
    const sowmithaNode = treeCheck.nodes.find((n) => n.id === "gen5-balappa-sowmitha")!;
    const divyanshiNode = treeCheck.nodes.find((n) => n.id === "gen5-balappa-divyanshi")!;
    assert.ok(abigailNode && ivanNode && kaavikaNode && sowmithaNode && divyanshiNode);
    assert.ok(abigailNode.position.x < ivanNode.position.x, "Abigail Kenisha should appear before Ivan Johanna");
    assert.ok(kaavikaNode.position.x < sowmithaNode.position.x, "Kaavika should appear before Sowmitha");
    assert.equal((abigailNode.data as { generation: number }).generation, 5);
    assert.equal((divyanshiNode.data as { generation: number }).generation, 5);

    const allPersonNodes = treeCheck.nodes.filter((n) => n.type === "personNode");
    for (let i = 0; i < allPersonNodes.length; i++) {
      for (let j = i + 1; j < allPersonNodes.length; j++) {
        const a = allPersonNodes[i];
        const b = allPersonNodes[j];
        const ad = a.data as { cardWidth: number; cardHeight: number };
        const bd = b.data as { cardWidth: number; cardHeight: number };
        const ox =
          Math.min(a.position.x + ad.cardWidth, b.position.x + bd.cardWidth) -
          Math.max(a.position.x, b.position.x);
        const oy =
          Math.min(a.position.y + ad.cardHeight, b.position.y + bd.cardHeight) -
          Math.max(a.position.y, b.position.y);
        assert.ok(!(ox > 0 && oy > 0), `Overlap between ${a.id} and ${b.id}`);
      }
    }
    const initialCount = init.people.length;

    // Stage two concurrent edit requests on the same person modifying DIFFERENT fields
    const reqAId = createId("req");
    const reqBId = createId("req");
    const targetSnapshot = { ...init.people.find((p) => p.id === "gen2-ramappa")! };

    await mutateStore((store) => {
      const now = new Date().toISOString();
      store.pendingChanges.push(
        {
          id: reqAId,
          requestType: "EDIT_PERSON",
          status: "PENDING",
          submitterName: "Relative A",
          submitterEmail: null,
          submitterRelation: null,
          submitterNote: null,
          targetPersonId: targetSnapshot.id,
          targetRelationshipId: null,
          affectedBranch: "Lachamaiah + Shivamma",
          baseSnapshot: targetSnapshot as unknown as Record<string, unknown>,
          proposedData: { personId: targetSnapshot.id, updates: { location: "Warangal" } },
          diffSummary: [{ field: "location", label: "Location", before: "—", after: "Warangal" }],
          duplicateWarnings: null,
          approveTokenHash: null,
          rejectTokenHash: null,
          tokenExpiresAt: null,
          tokenUsedAt: null,
          emailStatus: "NOT_CONFIGURED",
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
        },
        {
          id: reqBId,
          requestType: "EDIT_PERSON",
          status: "PENDING",
          submitterName: "Relative B",
          submitterEmail: null,
          submitterRelation: null,
          submitterNote: null,
          targetPersonId: targetSnapshot.id,
          targetRelationshipId: null,
          affectedBranch: "Lachamaiah + Shivamma",
          baseSnapshot: targetSnapshot as unknown as Record<string, unknown>,
          proposedData: { personId: targetSnapshot.id, updates: { occupation: "Farmer" } },
          diffSummary: [{ field: "occupation", label: "Occupation", before: "—", after: "Farmer" }],
          duplicateWarnings: null,
          approveTokenHash: null,
          rejectTokenHash: null,
          tokenExpiresAt: null,
          tokenUsedAt: null,
          emailStatus: "NOT_CONFIGURED",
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
        }
      );
      return { result: null, save: true };
    });

    // Pending changes must NOT affect live tree yet
    const beforeApprove = await readStore();
    assert.equal(beforeApprove.people.length, initialCount);
    assert.equal(beforeApprove.people.find((p) => p.id === targetSnapshot.id)!.location, null);

    // Approve both concurrently
    const [resA, resB] = await Promise.all([
      processPendingDecision({
        pendingChangeId: reqAId,
        decision: "APPROVE",
        actorEmail: "mekalafamily000@gmail.com",
        actorType: "ADMIN_DASHBOARD",
      }),
      processPendingDecision({
        pendingChangeId: reqBId,
        decision: "APPROVE",
        actorEmail: "mekalafamily000@gmail.com",
        actorType: "GMAIL_LINK",
      }),
    ]);

    assert.equal(resA.ok, true);
    assert.equal(resB.ok, true);

    // Double approval must be blocked cleanly
    const dupRes = await processPendingDecision({
      pendingChangeId: reqAId,
      decision: "APPROVE",
      actorEmail: "mekalafamily000@gmail.com",
      actorType: "GMAIL_LINK",
    });
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.status, 409);

    // BOTH concurrent edits are preserved!
    const afterApprove = await readStore();
    const updatedPerson = afterApprove.people.find((p) => p.id === targetSnapshot.id)!;
    assert.equal(updatedPerson.location, "Warangal");
    assert.equal(updatedPerson.occupation, "Farmer");
    assert.equal(afterApprove.auditLogs.length, 2);

    // Chained BATCH_UPDATE: Add spouse Test Spouse to Bond + add child linked to both via tempId
    const batchId = createId("req");
    await mutateStore((store) => {
      const now = new Date().toISOString();
      store.pendingChanges.push({
        id: batchId,
        requestType: "BATCH_UPDATE",
        status: "PENDING",
        submitterName: "Family Editor",
        submitterEmail: null,
        submitterRelation: null,
        submitterNote: null,
        targetPersonId: "gen5-bond",
        targetRelationshipId: null,
        affectedBranch: "Lachamaiah + Shivamma → Ramappa → Johnwesely → Bhaskar → Abhilash (Bond)",
        baseSnapshot: null,
        proposedData: {
          operations: [
            {
              kind: "ADD_PERSON",
              tempId: "draft-spouse",
              person: {
                firstName: "Test Spouse",
                lastName: "",
                displayName: "Test Spouse",
                gender: "FEMALE",
                isLiving: true,
              },
              connection: {
                relatedPersonId: "gen5-bond",
                relationRole: "SPOUSE",
              },
            },
            {
              kind: "ADD_PERSON",
              tempId: "draft-kid",
              person: {
                firstName: "Test",
                lastName: "Child",
                displayName: "Test Child",
                gender: "UNKNOWN",
                isLiving: true,
              },
              connection: {
                relatedPersonId: "gen5-bond",
                relationRole: "CHILD",
                secondaryParentId: "draft-spouse",
              },
            },
          ],
        },
        diffSummary: [
          { field: "add-spouse", label: "Add: Test Spouse", before: "—", after: "Wife / Husband of Abhilash (Bond)" },
          { field: "add-kid", label: "Add: Test Child", before: "—", after: "Child of Abhilash (Bond) & Test Spouse" },
        ],
        duplicateWarnings: null,
        approveTokenHash: null,
        rejectTokenHash: null,
        tokenExpiresAt: null,
        tokenUsedAt: null,
        emailStatus: "NOT_CONFIGURED",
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
      });
      return { result: null, save: true };
    });

    const batchRes = await processPendingDecision({
      pendingChangeId: batchId,
      decision: "APPROVE",
      actorEmail: "mekalafamily000@gmail.com",
      actorType: "GMAIL_LINK",
    });
    assert.equal(batchRes.ok, true);

    const afterBatch = await readStore();
    const spouse = afterBatch.people.find((p) => p.displayName === "Test Spouse");
    const kid = afterBatch.people.find((p) => p.displayName === "Test Child");
    assert.ok(spouse, "Test Spouse should be added on batch approval");
    assert.ok(kid, "Test Child should be added on batch approval");
    assert.ok(
      afterBatch.relationships.some(
        (r) =>
          r.type === "SPOUSE" &&
          ((r.fromPersonId === "gen5-bond" && r.toPersonId === spouse.id) ||
            (r.fromPersonId === spouse.id && r.toPersonId === "gen5-bond"))
      ),
      "Bond and Test Spouse should be linked as spouse"
    );
    assert.ok(
      afterBatch.relationships.some(
        (r) => r.type === "PARENT_CHILD" && r.fromPersonId === spouse.id && r.toPersonId === kid.id
      ),
      "Test Spouse should be linked as parent of Test Child"
    );
  } finally {
    if (prevPath === undefined) {
      delete process.env.DATA_STORE_PATH;
    } else {
      process.env.DATA_STORE_PATH = prevPath;
    }
    await rm(tmpFile, { force: true });
  }
});

test("surname helpers only show explicit surnames and keep initials distinct", () => {
  assert.deepEqual(
    getPersonNameParts({ firstName: "Lachamaiah", lastName: "Mekala", displayName: "Lachamaiah" }),
    { surname: "Mekala", givenName: "Lachamaiah" }
  );
  assert.deepEqual(
    getPersonNameParts({
      firstName: "Swarna Latha (Kamala)",
      lastName: "",
      displayName: "Swarna Latha (Kamala)",
    }),
    { surname: "", givenName: "Swarna Latha (Kamala)" }
  );
  assert.equal(
    formatPersonFullName({ firstName: "Lachamaiah", lastName: "Mekala", displayName: "Lachamaiah" }),
    "Mekala Lachamaiah"
  );
  assert.equal(
    formatPersonFullName({ firstName: "Sarah", lastName: "", displayName: "Sarah" }),
    "Sarah"
  );
  assert.equal(getInitials("Mekala Lachamaiah", "Mekala"), "LA");
  assert.equal(getInitials("Pedda Lasmappa", "Mekala"), "PL");
  assert.equal(getInitials("Swarna Latha (Kamala)", ""), "SL");
});

test("dynamic card dimensions keep big portraits and expand name width with name length", () => {
  const base: PersonDTO = {
    ...samplePeople[0],
    isRootAncestor: false,
    lastName: "",
    displayName: "Short",
  };
  const maleShort = getPersonCardDimensions({ ...base, gender: "MALE", displayName: "Prem" });
  const maleLong = getPersonCardDimensions({
    ...base,
    gender: "MALE",
    displayName: "Sunder Raj (Anandam)",
  });
  const femaleShort = getPersonCardDimensions({ ...base, gender: "FEMALE", displayName: "Indra" });
  const femaleLong = getPersonCardDimensions({
    ...base,
    gender: "FEMALE",
    displayName: "Swarna Latha (Kamala)",
  });

  // Portraits stay big and identical size for non-root males and females
  assert.equal(maleShort.portraitSize, 124);
  assert.equal(maleLong.portraitSize, 124);
  assert.equal(femaleShort.portraitSize, 124);
  assert.equal(femaleLong.portraitSize, 124);

  // Total width expands cleanly to accommodate longer names
  assert.ok(maleLong.width > maleShort.width);
  assert.ok(femaleLong.width > femaleShort.width);
});

test("extended wife family cluster aligns by generation with zero overlaps and cross-family edge", () => {
  const extendedPeople: PersonDTO[] = [
    ...samplePeople,
    {
      ...samplePeople[0],
      id: "inlaw-father",
      firstName: "Narayana",
      lastName: "Reddy",
      displayName: "Narayana",
      gender: "MALE",
      isRootAncestor: false,
      rootOrder: null,
      generationOverride: null,
      branchLabel: "Wife Family",
    },
    {
      ...samplePeople[1],
      id: "inlaw-mother",
      firstName: "Padma",
      lastName: "Reddy",
      displayName: "Padma",
      gender: "FEMALE",
      isRootAncestor: false,
      rootOrder: null,
      generationOverride: null,
      branchLabel: "Wife Family",
    },
    {
      ...samplePeople[2],
      id: "inlaw-brother",
      firstName: "Kiran",
      lastName: "Reddy",
      displayName: "Kiran",
      gender: "MALE",
      isRootAncestor: false,
      rootOrder: null,
      generationOverride: null,
      branchLabel: "Wife Family",
    },
    {
      ...samplePeople[4],
      id: "inlaw-nephew",
      firstName: "Rohan",
      lastName: "Reddy",
      displayName: "Rohan",
      gender: "MALE",
      isRootAncestor: false,
      rootOrder: null,
      generationOverride: null,
      branchLabel: "Wife Family",
    },
  ];

  const extendedRels: RelationshipDTO[] = [
    ...sampleRelationships,
    { id: "ir1", type: "SPOUSE", fromPersonId: "inlaw-father", toPersonId: "inlaw-mother", marriageYear: null, notes: null },
    { id: "ir2", type: "PARENT_CHILD", fromPersonId: "inlaw-father", toPersonId: "gen2-ram-spouse", marriageYear: null, notes: null },
    { id: "ir3", type: "PARENT_CHILD", fromPersonId: "inlaw-mother", toPersonId: "gen2-ram-spouse", marriageYear: null, notes: null },
    { id: "ir4", type: "PARENT_CHILD", fromPersonId: "inlaw-father", toPersonId: "inlaw-brother", marriageYear: null, notes: null },
    { id: "ir5", type: "PARENT_CHILD", fromPersonId: "inlaw-mother", toPersonId: "inlaw-brother", marriageYear: null, notes: null },
    { id: "ir6", type: "PARENT_CHILD", fromPersonId: "inlaw-brother", toPersonId: "inlaw-nephew", marriageYear: null, notes: null },
  ];

  const tree = buildTreeResponse(extendedPeople, extendedRels);
  const pNodes = tree.nodes.filter((n) => n.type === "personNode");
  assert.equal(pNodes.length, extendedPeople.length);

  // Zero bounding-box overlaps between ANY pair of nodes
  for (let i = 0; i < pNodes.length; i++) {
    for (let j = i + 1; j < pNodes.length; j++) {
      const a = pNodes[i];
      const b = pNodes[j];
      const ad = a.data as { cardWidth: number; cardHeight: number };
      const bd = b.data as { cardWidth: number; cardHeight: number };
      const ox = Math.min(a.position.x + ad.cardWidth, b.position.x + bd.cardWidth) - Math.max(a.position.x, b.position.x);
      const oy = Math.min(a.position.y + ad.cardHeight, b.position.y + bd.cardHeight) - Math.max(a.position.y, b.position.y);
      assert.ok(!(ox > 0 && oy > 0), `Overlap between ${a.id} and ${b.id}`);
    }
  }

  // Wife's parents' portrait centers align at Generation 1 (same horizontal line as Lachamaiah + Shivamma)
  const rootNode = pNodes.find((n) => n.id === "gen1-lachamaiah")!;
  const inlawFatherNode = pNodes.find((n) => n.id === "inlaw-father")!;
  const inlawBrotherNode = pNodes.find((n) => n.id === "inlaw-brother")!;
  const ramSpouseNode = pNodes.find((n) => n.id === "gen2-ram-spouse")!;
  const centerY = (n: (typeof pNodes)[number]) =>
    n.position.y + ((n.data as { portraitSize: number }).portraitSize / 2);
  assert.equal(centerY(inlawFatherNode), centerY(rootNode));
  assert.equal(centerY(inlawBrotherNode), centerY(ramSpouseNode));

  // Cross-family edge connects in-law parents' union node directly to the wife
  const extEdge = tree.edges.find(
    (e) => e.target === "gen2-ram-spouse" && e.data?.relationshipType === "PARENT_CHILD"
  );
  assert.ok(extEdge, "Expected extended family PARENT_CHILD edge to wife");
  assert.equal(extEdge.style?.stroke, "#9A4E6C");
});

test("photo upload schema and ID validation allow /api/uploads/<uuid> and block traversal", () => {
  const validUuid = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(isValidPhotoId(validUuid), true);
  assert.equal(isValidPhotoId("../secret"), false);
  assert.equal(isValidPhotoId("not-a-uuid"), false);

  const okApi = createChangeRequestSchema.safeParse({
    requestType: "ADD_PERSON",
    submitterName: "Test User",
    payload: {
      person: {
        firstName: "Photo",
        lastName: "Check",
        gender: "UNKNOWN",
        isLiving: true,
        photoUrl: `/api/uploads/${validUuid}`,
      },
    },
  });
  assert.equal(okApi.success, true);

  const badTraversal = createChangeRequestSchema.safeParse({
    requestType: "ADD_PERSON",
    submitterName: "Test User",
    payload: {
      person: {
        firstName: "Photo",
        lastName: "Check",
        gender: "UNKNOWN",
        isLiving: true,
        photoUrl: "/api/uploads/../secret",
      },
    },
  });
  assert.equal(badTraversal.success, false);
});

test("storage status detects local-file, Vercel ephemeral-tmp, and Redis modes", () => {
  const prevVercel = process.env.VERCEL;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevKvUrl = process.env.KV_REST_API_URL;
  const prevKvToken = process.env.KV_REST_API_TOKEN;
  const prevRedisUrl = process.env.REDIS_URL;

  try {
    delete process.env.VERCEL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.REDIS_URL;

    assert.equal(getStorageStatus().mode, "local-file");
    assert.equal(getStorageStatus().persistent, true);

    process.env.VERCEL = "1";
    const ephemeral = getStorageStatus();
    assert.equal(ephemeral.mode, "ephemeral-tmp");
    assert.equal(ephemeral.persistent, false);
    assert.ok(ephemeral.warning?.includes("UPSTASH_REDIS_REST_URL"));

    process.env.REDIS_URL = "redis://example:6379";
    assert.ok(getStorageStatus().warning?.includes("Found REDIS_URL"));

    process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
    const redis = getStorageStatus();
    assert.equal(redis.mode, "redis");
    assert.equal(redis.persistent, true);
    assert.equal(redis.warning, null);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevKvUrl === undefined) delete process.env.KV_REST_API_URL;
    else process.env.KV_REST_API_URL = prevKvUrl;
    if (prevKvToken === undefined) delete process.env.KV_REST_API_TOKEN;
    else process.env.KV_REST_API_TOKEN = prevKvToken;
    if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedisUrl;
  }
});

test("Redis photo upload and retrieval persist photos separately from the tree store", async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevVercel = process.env.VERCEL;
  const origFetch = globalThis.fetch;
  const globalStore = globalThis as unknown as { __mekalaMemoryStore?: unknown };
  const prevMemoryStore = globalStore.__mekalaMemoryStore;

  const kv = new Map<string, string>();
  process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
  process.env.VERCEL = "1";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/get/")) {
      const key = decodeURIComponent(url.split("/get/")[1]);
      return new Response(JSON.stringify({ result: kv.get(key) ?? null }), { status: 200 });
    }
    if (url.includes("/set/")) {
      const key = decodeURIComponent(url.split("/set/")[1]);
      kv.set(key, String(init?.body ?? ""));
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    // Valid minimal 1x1 PNG bytes
    const pngBytes = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
      "hex"
    );

    const form = new FormData();
    form.append("file", new File([pngBytes], "portrait.png", { type: "image/png" }));
    const postRes = await uploadPost(new Request("http://localhost/api/uploads", { method: "POST", body: form }));
    assert.equal(postRes.status, 201);
    const { url } = (await postRes.json()) as { url: string };
    assert.ok(url.startsWith("/api/uploads/"));
    const photoId = url.replace("/api/uploads/", "");
    assert.equal(isValidPhotoId(photoId), true);

    // Stored under its own mekala:photo:<id> key, NOT inside the tree store key
    assert.ok(kv.has(`mekala:photo:${photoId}`));
    assert.equal(kv.has("mekala:family-tree:v3"), false);

    // GET route serves raw image bytes with immutable cache headers
    const getRes = await uploadGet(new Request(`http://localhost${url}`), {
      params: Promise.resolve({ id: photoId }),
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("Content-Type"), "image/png");
    assert.ok(getRes.headers.get("Cache-Control")?.includes("immutable"));
    const returned = Buffer.from(await getRes.arrayBuffer());
    assert.deepEqual(returned, pngBytes);

    // Direct helper round-trip
    const direct = await getUploadedPhotoFromRedis(photoId);
    assert.equal(direct?.contentType, "image/png");
    assert.deepEqual(direct?.buffer, pngBytes);

    // Existing Redis store with rootOrder: null keeps photoUrl and orders Srujan Raj before Pruthvi Raj
    kv.set(
      "mekala:family-tree:v3",
      JSON.stringify({
        version: 2,
        adminUsers: [],
        people: [
          {
            id: "gen5-pruthvi-raj",
            firstName: "Pruthvi Raj",
            lastName: "Gudise",
            displayName: "Pruthvi Raj",
            alternateName: null,
            gender: "MALE",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: "/api/uploads/123e4567-e89b-12d3-a456-426614174000",
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: null,
            generationOverride: null,
            branchLabel: "Johnwesely Family",
            normalizedKey: "pruthvi raj",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "gen5-srujan-raj",
            firstName: "Srujan Raj",
            lastName: "Gudise",
            displayName: "Srujan Raj",
            alternateName: null,
            gender: "MALE",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: "/api/uploads/223e4567-e89b-12d3-a456-426614174000",
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: null,
            generationOverride: null,
            branchLabel: "Johnwesely Family",
            normalizedKey: "srujan raj",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        relationships: [],
        pendingChanges: [],
        auditLogs: [],
      })
    );
    const loadedOrderStore = await readStore();
    const srujanLoaded = loadedOrderStore.people.find((p) => p.id === "gen5-srujan-raj")!;
    const pruthviLoaded = loadedOrderStore.people.find((p) => p.id === "gen5-pruthvi-raj")!;
    assert.equal(srujanLoaded.rootOrder, 1);
    assert.equal(pruthviLoaded.rootOrder, 2);
    assert.equal(
      srujanLoaded.photoUrl,
      "/api/uploads/223e4567-e89b-12d3-a456-426614174000"
    );
    assert.equal(
      pruthviLoaded.photoUrl,
      "/api/uploads/123e4567-e89b-12d3-a456-426614174000"
    );
    assert.ok(loadedOrderStore.appliedMigrations?.includes("order-srujan-before-pruthvi-v2"));

    // Also works if Srujan Raj and Pruthvi Raj were recreated with custom IDs and reversed rootOrder
    kv.set(
      "mekala:family-tree:v3",
      JSON.stringify({
        version: 2,
        adminUsers: [],
        people: [
          {
            id: "person-pruthvi-custom",
            firstName: "Pruthvi Raj",
            lastName: "Gudise",
            displayName: "Pruthvi Raj",
            alternateName: null,
            gender: "MALE",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: "/api/uploads/123e4567-e89b-12d3-a456-426614174000",
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: 1,
            generationOverride: null,
            branchLabel: "Johnwesely Family",
            normalizedKey: "pruthvi raj",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "person-srujan-custom",
            firstName: "Srujan Raj",
            lastName: "Gudise",
            displayName: "Srujan Raj",
            alternateName: null,
            gender: "MALE",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: "/api/uploads/223e4567-e89b-12d3-a456-426614174000",
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: 2,
            generationOverride: null,
            branchLabel: "Johnwesely Family",
            normalizedKey: "srujan raj",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        relationships: [],
        pendingChanges: [],
        auditLogs: [],
      })
    );
    const customOrderStore = await readStore();
    assert.equal(customOrderStore.people.find((p) => p.id === "person-srujan-custom")?.rootOrder, 1);
    assert.equal(customOrderStore.people.find((p) => p.id === "person-pruthvi-custom")?.rootOrder, 2);

    // Moon before Garden migration works on existing Redis store with null rootOrder
    kv.set(
      "mekala:family-tree:v3",
      JSON.stringify({
        version: 2,
        appliedMigrations: ["balappa-diwakar-family-v1", "order-srujan-before-pruthvi-v2"],
        adminUsers: [],
        people: [
          {
            id: "gen5-garden",
            firstName: "Garden",
            lastName: "Mekala",
            displayName: "Garden",
            alternateName: null,
            gender: "UNKNOWN",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: null,
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: null,
            generationOverride: null,
            branchLabel: "Prakasham Family",
            normalizedKey: "garden",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "gen5-moon",
            firstName: "Moon",
            lastName: "Mekala",
            displayName: "Moon",
            alternateName: null,
            gender: "UNKNOWN",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: true,
            photoUrl: null,
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: null,
            generationOverride: null,
            branchLabel: "Prakasham Family",
            normalizedKey: "moon",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        relationships: [],
        pendingChanges: [],
        auditLogs: [],
      })
    );
    const moonGardenStore = await readStore();
    assert.equal(moonGardenStore.people.find((p) => p.id === "gen5-moon")?.rootOrder, 1);
    assert.equal(moonGardenStore.people.find((p) => p.id === "gen5-garden")?.rootOrder, 2);
    assert.ok(moonGardenStore.appliedMigrations?.includes("order-moon-before-garden-v1"));

    // Tree layout strictly renders Srujan Raj left of Pruthvi Raj and Moon left of Garden even with reversed rootOrder
    const forcedOrderTree = buildTreeResponse(
      [
        { ...samplePeople[0], id: "gen4-sathyamma", isRootAncestor: true, rootOrder: 1 },
        { ...samplePeople[1], id: "gen4-narsimlu", isRootAncestor: true, rootOrder: 2 },
        {
          ...samplePeople[4],
          id: "custom-pruthvi",
          firstName: "Pruthvi Raj",
          lastName: "Gudise",
          displayName: "Pruthvi Raj",
          isRootAncestor: false,
          rootOrder: 1,
          birthYear: null,
        },
        {
          ...samplePeople[4],
          id: "custom-srujan",
          firstName: "Srujan Raj",
          lastName: "Gudise",
          displayName: "Srujan Raj",
          isRootAncestor: false,
          rootOrder: 2,
          birthYear: null,
        },
      ],
      [
        { id: "fp1", type: "SPOUSE", fromPersonId: "gen4-sathyamma", toPersonId: "gen4-narsimlu", marriageYear: null, notes: null },
        { id: "fp2", type: "PARENT_CHILD", fromPersonId: "gen4-sathyamma", toPersonId: "custom-pruthvi", marriageYear: null, notes: null },
        { id: "fp3", type: "PARENT_CHILD", fromPersonId: "gen4-sathyamma", toPersonId: "custom-srujan", marriageYear: null, notes: null },
      ]
    );
    const forcedSrujan = forcedOrderTree.nodes.find((n) => n.id === "custom-srujan")!;
    const forcedPruthvi = forcedOrderTree.nodes.find((n) => n.id === "custom-pruthvi")!;
    assert.ok(
      forcedSrujan.position.x < forcedPruthvi.position.x,
      "Srujan Raj must always render left of Pruthvi Raj even if rootOrder was reversed"
    );

    // Existing Redis store gets non-destructive Balappa addition once and keeps photos/deletions
    kv.set(
      "mekala:family-tree:v3",
      JSON.stringify({
        version: 2,
        adminUsers: [],
        people: [
          {
            id: "gen2-balappa",
            firstName: "Balappa",
            lastName: "Mekala",
            displayName: "Balappa",
            alternateName: null,
            gender: "MALE",
            birthYear: null,
            birthDate: null,
            deathYear: null,
            deathDate: null,
            isLiving: false,
            photoUrl: null,
            location: null,
            occupation: null,
            bio: null,
            isRootAncestor: false,
            rootOrder: 3,
            generationOverride: null,
            branchLabel: "Balappa Branch",
            normalizedKey: "balappa",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        relationships: [],
        pendingChanges: [],
        auditLogs: [],
      })
    );
    const migratedStore = await readStore();
    assert.ok(migratedStore.people.some((p) => p.id === "gen2-ratnamma"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen3-balappa-diwakar"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen3-balappa-varamma"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen4-balappa-pinky-husband"));
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen3-balappa-sulochana")?.displayName,
      "Swaroopa"
    );
    assert.ok(migratedStore.appliedMigrations?.includes("balappa-diwakar-family-v1"));
    assert.ok(migratedStore.appliedMigrations?.includes("balappa-ratnamma-swaroopa-v1"));
    assert.ok(migratedStore.appliedMigrations?.includes("diwakar-family-details-v1"));
    assert.ok(migratedStore.appliedMigrations?.includes("mekala-daughters-surname-v1"));
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-kiriti")?.lastName,
      "Mekala"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-kiriti-husband")?.lastName,
      ""
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen5-balappa-abigail-kenisha")?.lastName,
      ""
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-kiriti")?.displayName,
      "Ratna Kireeti"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-kiriti-husband")?.displayName,
      "Kiran Kumar"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-keerthi")?.displayName,
      "Swarna Sri Keerthi"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-keerthi-husband")?.displayName,
      "Laxman Muthu"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-pinky")?.displayName,
      "Divya Kiranmai (Pinky)"
    );
    assert.equal(
      migratedStore.people.find((p) => p.id === "gen4-balappa-pinky-husband")?.displayName,
      "Tejash"
    );
    assert.ok(migratedStore.people.some((p) => p.id === "gen5-balappa-abigail-kenisha"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen5-balappa-ivan-johanna"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen5-balappa-kaavika"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen5-balappa-sowmitha"));
    assert.ok(migratedStore.people.some((p) => p.id === "gen5-balappa-divyanshi"));

    // Deleting a newly migrated member stays deleted on subsequent reads (never resurrected)
    migratedStore.people = migratedStore.people.filter((p) => p.id !== "gen4-balappa-pinky-husband");
    kv.set("mekala:family-tree:v3", JSON.stringify(migratedStore));
    const afterUserDelete = await readStore();
    assert.equal(
      afterUserDelete.people.some((p) => p.id === "gen4-balappa-pinky-husband"),
      false
    );

    // Corrupted Redis tree JSON throws instead of silently overwriting
    kv.set("mekala:family-tree:v3", JSON.stringify({ broken: true }));
    await assert.rejects(() => readStore(), /invalid format/i);

    // Invalid photo ID returns 400
    const badGet = await uploadGet(new Request("http://localhost/api/uploads/bad"), {
      params: Promise.resolve({ id: "bad" }),
    });
    assert.equal(badGet.status, 400);

    // Redis error inside HTTP 200 JSON payload fails loudly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "WRONGTYPE" }), { status: 200 })) as typeof fetch;
    await assert.rejects(
      () => saveUploadedPhotoToRedis(photoId, "image/png", pngBytes),
      /Redis SET error/i
    );
  } finally {
    globalThis.fetch = origFetch;
    if (prevMemoryStore === undefined) delete globalStore.__mekalaMemoryStore;
    else globalStore.__mekalaMemoryStore = prevMemoryStore;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test("BATCH_UPDATE DELETE_PERSON removes a member and their links, protects roots, and handles draft nodes", async () => {
  const validSchema = createChangeRequestSchema.safeParse({
    requestType: "BATCH_UPDATE",
    submitterName: "Family Editor",
    payload: {
      operations: [{ kind: "DELETE_PERSON", personId: "gen5-blessy" }],
    },
  });
  assert.equal(validSchema.success, true);

  const tmpFile = path.join(os.tmpdir(), `mekala-delete-test-${Date.now()}.json`);
  const prevPath = process.env.DATA_STORE_PATH;
  process.env.DATA_STORE_PATH = tmpFile;

  try {
    const init = await readStore();
    const initialPeopleCount = init.people.length;
    assert.ok(init.people.some((p) => p.id === "gen5-blessy"));
    assert.ok(
      init.relationships.some(
        (r) => r.fromPersonId === "gen5-blessy" || r.toPersonId === "gen5-blessy"
      )
    );

    const deleteId = createId("req");
    const rootDeleteId = createId("req");
    const draftDeleteId = createId("req");

    await mutateStore((store) => {
      const now = new Date().toISOString();
      const base = {
        requestType: "BATCH_UPDATE" as const,
        status: "PENDING" as const,
        submitterName: "Family Editor",
        submitterEmail: null,
        submitterRelation: null,
        submitterNote: null,
        targetPersonId: null,
        targetRelationshipId: null,
        affectedBranch: "Lachamaiah + Shivamma",
        baseSnapshot: null,
        diffSummary: [{ field: "del", label: "Delete Member", before: "On tree", after: "Removed" }],
        duplicateWarnings: null,
        approveTokenHash: null,
        rejectTokenHash: null,
        tokenExpiresAt: null,
        tokenUsedAt: null,
        emailStatus: "NOT_CONFIGURED" as const,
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
      store.pendingChanges.push(
        {
          ...base,
          id: deleteId,
          proposedData: {
            operations: [{ kind: "DELETE_PERSON", personId: "gen5-blessy" }],
          },
        },
        {
          ...base,
          id: rootDeleteId,
          proposedData: {
            operations: [{ kind: "DELETE_PERSON", personId: "gen1-lachamaiah" }],
          },
        },
        {
          ...base,
          id: draftDeleteId,
          proposedData: {
            operations: [
              {
                kind: "ADD_PERSON",
                tempId: "draft-temp-1",
                person: {
                  firstName: "Temp",
                  lastName: "Person",
                  displayName: "Temp Person",
                  gender: "UNKNOWN",
                  isLiving: true,
                },
                connection: {
                  relatedPersonId: "gen5-bond",
                  relationRole: "CHILD",
                },
              },
              {
                kind: "DELETE_PERSON",
                personId: "draft-temp-1",
              },
            ],
          },
        }
      );
      return { result: null, save: true };
    });

    // Root ancestor cannot be deleted
    const rootRes = await processPendingDecision({
      pendingChangeId: rootDeleteId,
      decision: "APPROVE",
      actorEmail: "mekalafamily000@gmail.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(rootRes.ok, false);
    assert.equal(rootRes.status, 409);

    // Deleting a non-root member removes them AND their relationships cleanly
    const delRes = await processPendingDecision({
      pendingChangeId: deleteId,
      decision: "APPROVE",
      actorEmail: "mekalafamily000@gmail.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(delRes.ok, true);

    // Adding then deleting a draft member in the same batch leaves no dangling person or edge
    const draftRes = await processPendingDecision({
      pendingChangeId: draftDeleteId,
      decision: "APPROVE",
      actorEmail: "mekalafamily000@gmail.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(draftRes.ok, true);

    const after = await readStore();
    assert.equal(after.people.length, initialPeopleCount - 1);
    assert.equal(
      after.people.some((p) => p.id === "gen5-blessy"),
      false
    );
    assert.equal(
      after.people.some((p) => p.displayName === "Temp Person"),
      false
    );
    assert.equal(
      after.relationships.some(
        (r) => r.fromPersonId === "gen5-blessy" || r.toPersonId === "gen5-blessy"
      ),
      false
    );
    assert.equal(
      after.people.some((p) => p.id === "gen1-lachamaiah"),
      true
    );
    // Ensure no relationship points to a missing person
    const personIds = new Set(after.people.map((p) => p.id));
    for (const rel of after.relationships) {
      assert.ok(personIds.has(rel.fromPersonId), `Dangling fromPersonId: ${rel.fromPersonId}`);
      assert.ok(personIds.has(rel.toPersonId), `Dangling toPersonId: ${rel.toPersonId}`);
    }
  } finally {
    if (prevPath === undefined) delete process.env.DATA_STORE_PATH;
    else process.env.DATA_STORE_PATH = prevPath;
    await rm(tmpFile, { force: true });
  }
});

test("replacing, rejecting, or deleting members cleans up unreferenced old photos from Redis", async () => {
  const oldId = "11111111-1111-4111-8111-111111111111";
  const newId = "22222222-2222-4222-8222-222222222222";
  const sharedId = "33333333-3333-4333-8333-333333333333";
  const rejectedId = "44444444-4444-4444-8444-444444444444";

  assert.equal(extractRedisPhotoId(`/api/uploads/${oldId}`), oldId);
  assert.equal(extractRedisPhotoId("/api/uploads/../secret"), null);
  assert.equal(extractRedisPhotoId("https://example.com/a.jpg"), null);
  assert.equal(extractLocalUploadFilename(`/uploads/${oldId}.jpg`), `${oldId}.jpg`);
  assert.equal(extractLocalUploadFilename("/uploads/../x.jpg"), null);

  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevVercel = process.env.VERCEL;
  const origFetch = globalThis.fetch;
  const globalStore = globalThis as unknown as { __mekalaMemoryStore?: unknown };
  const prevMemoryStore = globalStore.__mekalaMemoryStore;

  const kv = new Map<string, string>();
  process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
  process.env.VERCEL = "1";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/get/")) {
      const key = decodeURIComponent(url.split("/get/")[1]);
      return new Response(JSON.stringify({ result: kv.get(key) ?? null }), { status: 200 });
    }
    if (url.includes("/set/")) {
      const key = decodeURIComponent(url.split("/set/")[1]);
      kv.set(key, String(init?.body ?? ""));
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    if (url.includes("/del/")) {
      const key = decodeURIComponent(url.split("/del/")[1]);
      const existed = kv.delete(key) ? 1 : 0;
      return new Response(JSON.stringify({ result: existed }), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const dummyImg = JSON.stringify({ contentType: "image/jpeg", data: "AAAA" });
    kv.set(`mekala:photo:${oldId}`, dummyImg);
    kv.set(`mekala:photo:${newId}`, dummyImg);
    kv.set(`mekala:photo:${sharedId}`, dummyImg);
    kv.set(`mekala:photo:${rejectedId}`, dummyImg);

    const ts = "2026-01-01T00:00:00.000Z";
    const mkPerson = (id: string, name: string, photoUrl: string | null) => ({
      id,
      firstName: name,
      lastName: "Mekala",
      displayName: name,
      alternateName: null,
      gender: "MALE" as const,
      birthYear: null,
      birthDate: null,
      deathYear: null,
      deathDate: null,
      isLiving: true,
      photoUrl,
      location: null,
      occupation: null,
      bio: null,
      isRootAncestor: false,
      rootOrder: null,
      generationOverride: null,
      branchLabel: null,
      normalizedKey: name.toLowerCase(),
      createdAt: ts,
      updatedAt: ts,
    });
    const mkReq = (
      id: string,
      requestType: "EDIT_PERSON" | "BATCH_UPDATE",
      proposedData: Record<string, unknown>
    ) => ({
      id,
      requestType,
      status: "PENDING" as const,
      submitterName: "Tester",
      submitterEmail: null,
      submitterRelation: null,
      submitterNote: null,
      targetPersonId: null,
      targetRelationshipId: null,
      affectedBranch: "Test",
      baseSnapshot: null,
      proposedData,
      diffSummary: [],
      duplicateWarnings: null,
      approveTokenHash: null,
      rejectTokenHash: null,
      tokenExpiresAt: null,
      tokenUsedAt: null,
      emailStatus: "NOT_CONFIGURED" as const,
      emailError: null,
      emailSentAt: null,
      reviewedAt: null,
      reviewedById: null,
      reviewedByEmail: null,
      reviewChannel: null,
      reviewerNote: null,
      appliedEntityId: null,
      createdAt: ts,
      updatedAt: ts,
    });

    kv.set(
      "mekala:family-tree:v3",
      JSON.stringify({
        version: 2,
        appliedMigrations: ["balappa-diwakar-family-v1", "order-srujan-before-pruthvi-v2"],
        adminUsers: [],
        people: [
          mkPerson("p1", "Member One", `/api/uploads/${oldId}`),
          mkPerson("p2", "Member Two", `/api/uploads/${sharedId}`),
          mkPerson("p3", "Member Three", `/api/uploads/${sharedId}`),
        ],
        relationships: [],
        pendingChanges: [
          mkReq("req-replace", "BATCH_UPDATE", {
            operations: [
              {
                kind: "EDIT_PERSON",
                personId: "p1",
                updates: { photoUrl: `/api/uploads/${newId}` },
              },
            ],
          }),
          mkReq("req-delete-shared", "BATCH_UPDATE", {
            operations: [{ kind: "DELETE_PERSON", personId: "p2" }],
          }),
          mkReq("req-reject-upload", "EDIT_PERSON", {
            personId: "p1",
            updates: { photoUrl: `/api/uploads/${rejectedId}` },
          }),
        ],
        auditLogs: [],
      })
    );

    // 1. Replacing p1's photo deletes oldId from Redis, keeps newId
    const r1 = await processPendingDecision({
      pendingChangeId: "req-replace",
      decision: "APPROVE",
      actorEmail: "admin@example.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(r1.ok, true);
    assert.equal(kv.has(`mekala:photo:${oldId}`), false, "Replaced old photo must be deleted");
    assert.equal(kv.has(`mekala:photo:${newId}`), true, "New active photo must remain");

    // 2. Deleting p2 keeps sharedId because p3 still uses it
    const r2 = await processPendingDecision({
      pendingChangeId: "req-delete-shared",
      decision: "APPROVE",
      actorEmail: "admin@example.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(r2.ok, true);
    assert.equal(kv.has(`mekala:photo:${sharedId}`), true, "Shared photo still in use must remain");

    // 3. Rejecting req-reject-upload deletes rejectedId from Redis
    const r3 = await processPendingDecision({
      pendingChangeId: "req-reject-upload",
      decision: "REJECT",
      actorEmail: "admin@example.com",
      actorType: "ADMIN_DASHBOARD",
    });
    assert.equal(r3.ok, true);
    assert.equal(kv.has(`mekala:photo:${rejectedId}`), false, "Rejected uploaded photo must be deleted");
  } finally {
    globalThis.fetch = origFetch;
    if (prevMemoryStore === undefined) delete globalStore.__mekalaMemoryStore;
    else globalStore.__mekalaMemoryStore = prevMemoryStore;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});
