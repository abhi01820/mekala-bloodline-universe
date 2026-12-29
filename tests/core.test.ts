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
import { createId, mutateStore, readStore } from "../src/lib/store";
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
    assert.equal(init.people.length, 60);
    const treeCheck = buildTreeResponse(init.people, init.relationships);
    assert.equal(treeCheck.stats.maxGeneration, 5);
    assert.equal(treeCheck.rootFocus.x, 0);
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
