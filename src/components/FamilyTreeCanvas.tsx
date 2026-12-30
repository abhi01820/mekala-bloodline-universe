"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import Link from "next/link";
import {
  AlertCircle,
  Compass,
  Crown,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Pencil,
  Save,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import type {
  BatchOperation,
  PersonDTO,
  RelationshipDTO,
  TreePersonNodeData,
  TreeResponseDTO,
} from "@/lib/types";
import { buildTreeResponse } from "@/lib/tree";
import { formatPersonFullName } from "@/lib/utils";
import { PersonNode } from "./PersonNode";
import { UnionNode } from "./UnionNode";
import { PersonDrawer } from "./PersonDrawer";
import {
  SuggestChangeModal,
  type RelationRoleOption,
  type SuggestModalMode,
} from "./SuggestChangeModal";
import { SaveDraftModal } from "./SaveDraftModal";
import { SiteFooter } from "./SiteFooter";
import { StarfieldBackground } from "./StarfieldBackground";

const nodeTypes = {
  personNode: PersonNode,
  unionNode: UnionNode,
};

interface DraftEntry {
  id: string;
  label: string;
  op: BatchOperation;
}

function applyDraftPreview(
  baseTree: TreeResponseDTO,
  drafts: DraftEntry[]
): TreeResponseDTO {
  if (drafts.length === 0) return baseTree;

  const people: PersonDTO[] = baseTree.people.map((p) => ({ ...p }));
  let relationships: RelationshipDTO[] = baseTree.relationships.map((r) => ({ ...r }));

  for (const { op } of drafts) {
    if (op.kind === "ADD_PERSON") {
      const p = op.person;
      const displayName =
        p.displayName?.trim() || [p.firstName, p.lastName || ""].filter(Boolean).join(" ").trim();
      people.push({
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
      });

      const conn = op.connection;
      if (conn?.relatedPersonId) {
        if (conn.relationRole === "CHILD") {
          relationships.push({
            id: `draft-r-${relationships.length}`,
            type: "PARENT_CHILD",
            fromPersonId: conn.relatedPersonId,
            toPersonId: op.tempId,
            marriageYear: null,
            notes: null,
          });
          if (conn.secondaryParentId && conn.secondaryParentId !== conn.relatedPersonId) {
            relationships.push({
              id: `draft-r-${relationships.length}`,
              type: "PARENT_CHILD",
              fromPersonId: conn.secondaryParentId,
              toPersonId: op.tempId,
              marriageYear: null,
              notes: null,
            });
          }
        } else if (conn.relationRole === "SPOUSE") {
          relationships.push({
            id: `draft-r-${relationships.length}`,
            type: "SPOUSE",
            fromPersonId: conn.relatedPersonId,
            toPersonId: op.tempId,
            marriageYear: null,
            notes: null,
          });
        } else if (conn.relationRole === "PARENT") {
          relationships.push({
            id: `draft-r-${relationships.length}`,
            type: "PARENT_CHILD",
            fromPersonId: op.tempId,
            toPersonId: conn.relatedPersonId,
            marriageYear: null,
            notes: null,
          });
        } else if (conn.relationRole === "SIBLING") {
          relationships.push({
            id: `draft-r-${relationships.length}`,
            type: "SIBLING",
            fromPersonId: conn.relatedPersonId,
            toPersonId: op.tempId,
            marriageYear: null,
            notes: null,
          });
          const anchorParents = relationships
            .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === conn.relatedPersonId)
            .map((r) => r.fromPersonId);
          for (const pid of anchorParents) {
            relationships.push({
              id: `draft-r-${relationships.length}`,
              type: "PARENT_CHILD",
              fromPersonId: pid,
              toPersonId: op.tempId,
              marriageYear: null,
              notes: null,
            });
          }
        }
      }
    } else if (op.kind === "EDIT_PERSON") {
      const target = people.find((p) => p.id === op.personId);
      if (target) {
        if (op.updates.firstName !== undefined) target.firstName = op.updates.firstName;
        if (op.updates.lastName !== undefined) target.lastName = op.updates.lastName;
        if (op.updates.displayName !== undefined) target.displayName = op.updates.displayName;
        if (op.updates.gender !== undefined) target.gender = op.updates.gender;
        if (op.updates.photoUrl !== undefined) target.photoUrl = op.updates.photoUrl;
      }
    } else if (op.kind === "ADD_RELATIONSHIP") {
      relationships.push({
        id: `draft-r-${relationships.length}`,
        type: op.type,
        fromPersonId: op.fromPersonId,
        toPersonId: op.toPersonId,
        marriageYear: null,
        notes: null,
      });
    } else if (op.kind === "REMOVE_RELATIONSHIP") {
      relationships = relationships.filter((r) => r.id !== op.relationshipId);
    } else if (op.kind === "DELETE_PERSON") {
      const idx = people.findIndex((p) => p.id === op.personId);
      if (idx !== -1) people.splice(idx, 1);
      relationships = relationships.filter(
        (r) => r.fromPersonId !== op.personId && r.toPersonId !== op.personId
      );
    }
  }

  return buildTreeResponse(people, relationships);
}

function FamilyTreeInner() {
  const { setCenter, fitView } = useReactFlow();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initialFocusDoneRef = useRef(false);
  const treeSignatureRef = useRef<string>("");

  const [baseTree, setBaseTree] = useState<TreeResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Ephemeral UI state — intentionally NEVER persisted across visits/refreshes
  const [editMode, setEditMode] = useState(false);
  const [drafts, setDrafts] = useState<DraftEntry[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);

  // Suggestion modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<SuggestModalMode>("ADD_PERSON");
  const [modalAnchor, setModalAnchor] = useState<PersonDTO | null>(null);
  const [modalRole, setModalRole] = useState<RelationRoleOption>("CHILD");

  const buildSignature = (data: TreeResponseDTO) =>
    JSON.stringify({
      p: data.people.map((p) => [
        p.id,
        p.firstName,
        p.lastName,
        p.displayName,
        p.photoUrl,
        p.gender,
        p.rootOrder,
        p.birthYear,
      ]),
      r: data.relationships.map((r) => [r.id, r.type, r.fromPersonId, r.toPersonId]),
      n: data.nodes.map((n) => [n.id, Math.round(n.position.x), Math.round(n.position.y)]),
    });

  const loadTree = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch("/api/tree", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to load family tree.");
      }
      const nextTree = data as TreeResponseDTO;
      const nextSig = buildSignature(nextTree);
      if (nextSig !== treeSignatureRef.current) {
        treeSignatureRef.current = nextSig;
        setBaseTree(nextTree);
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Failed to load family tree.");
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadTree(false);
  }, [loadTree]);

  // Automatically sync newly approved updates when tab is active
  useEffect(() => {
    const syncIfVisible = () => {
      if (document.visibilityState === "visible") {
        loadTree(true);
      }
    };
    const interval = setInterval(syncIfVisible, 10000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [loadTree]);

  // Active tree includes local staged draft edits only while in Edit Mode
  const tree = useMemo(() => {
    if (!baseTree) return null;
    if (!editMode || drafts.length === 0) return baseTree;
    return applyDraftPreview(baseTree, drafts);
  }, [baseTree, editMode, drafts]);

  const focusFirstGeneration = useCallback(
    (animate: boolean) => {
      if (!baseTree) return;
      const rect = containerRef.current?.getBoundingClientRect();
      const viewportWidth =
        rect?.width || (typeof window !== "undefined" ? window.innerWidth : 1200);
      const viewportHeight =
        rect?.height || (typeof window !== "undefined" ? window.innerHeight - 120 : 700);

      const fitZoomX = (viewportWidth * 0.82) / Math.max(baseTree.rootFocus.width, 460);
      const fitZoomY = (viewportHeight * 0.48) / Math.max(baseTree.rootFocus.height, 220);
      const zoom = Math.min(1.08, Math.max(0.55, Math.min(fitZoomX, fitZoomY)));
      const offsetY = Math.min(95, viewportHeight * 0.14);

      setCenter(baseTree.rootFocus.x, baseTree.rootFocus.y + offsetY / zoom, {
        zoom,
        duration: animate ? 550 : 0,
      });
    },
    [baseTree, setCenter]
  );

  useEffect(() => {
    if (!baseTree || initialFocusDoneRef.current) return;
    initialFocusDoneRef.current = true;
    const raf1 = requestAnimationFrame(() => focusFirstGeneration(false));
    const timer = setTimeout(() => focusFirstGeneration(false), 120);
    return () => {
      cancelAnimationFrame(raf1);
      clearTimeout(timer);
    };
  }, [baseTree, focusFirstGeneration]);

  const handleBackToFirstGen = useCallback(() => {
    setSelectedPersonId(null);
    setSearchQuery("");
    setMobileSearchOpen(false);
    focusFirstGeneration(true);
  }, [focusFirstGeneration]);

  const handleFitEntireTree = useCallback(() => {
    setSelectedPersonId(null);
    setMobileSearchOpen(false);
    fitView({ padding: 0.12, duration: 550, minZoom: 0.06, maxZoom: 1.2 });
  }, [fitView]);

  const handleExitEditMode = () => {
    setEditMode(false);
    setDrafts([]);
    setModalOpen(false);
    setSaveModalOpen(false);
    if (selectedPersonId?.startsWith("draft-")) {
      setSelectedPersonId(null);
    }
  };

  const handleStageOperation = (op: BatchOperation, label: string) => {
    setDrafts((prev) => [
      ...prev,
      { id: `d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label, op },
    ]);
  };

  const handleDeletePerson = (person: PersonDTO) => {
    if (person.isRootAncestor) return;
    handleStageOperation(
      { kind: "DELETE_PERSON", personId: person.id },
      `Delete ${formatPersonFullName(person)}`
    );
    if (selectedPersonId === person.id) {
      setSelectedPersonId(null);
    }
  };

  const handleRemoveDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleSubmitBatch = async (submitterName: string) => {
    const res = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestType: "BATCH_UPDATE",
        submitterName,
        payload: {
          operations: drafts.map((d) => d.op),
        },
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || "Could not submit your changes.");
    }
    setDrafts([]);
    setEditMode(false);
    if (selectedPersonId?.startsWith("draft-")) {
      setSelectedPersonId(null);
    }
    return { message: json.message, emailStatus: json.emailStatus };
  };

  const nodes: Node[] = useMemo(() => {
    if (!tree) return [];
    return tree.nodes.map((n) => {
      if (n.type === "personNode") {
        return {
          ...n,
          draggable: false,
          selectable: true,
          data: {
            ...n.data,
            isSelected: n.id === selectedPersonId,
          },
        };
      }
      return {
        ...n,
        draggable: false,
        selectable: false,
      };
    });
  }, [tree, selectedPersonId]);

  const edges: Edge[] = useMemo(() => {
    if (!tree) return [];
    return tree.edges.map((e) => ({
      ...e,
      focusable: false,
      interactionWidth: 0,
    }));
  }, [tree]);

  const selectedPerson = useMemo(() => {
    if (!tree || !selectedPersonId) return null;
    return tree.people.find((p) => p.id === selectedPersonId) ?? null;
  }, [tree, selectedPersonId]);

  const selectedBranchPath = useMemo(() => {
    if (!tree || !selectedPersonId) return "";
    const node = tree.nodes.find((n) => n.id === selectedPersonId);
    if (node && node.type === "personNode") {
      return (node.data as TreePersonNodeData).branchPath;
    }
    return "Lachamaiah + Shivamma";
  }, [tree, selectedPersonId]);

  const searchResults = useMemo(() => {
    if (!tree || searchQuery.trim().length < 2) return [];
    const q = searchQuery.trim().toLowerCase();
    return tree.people
      .filter((p) => formatPersonFullName(p).toLowerCase().includes(q))
      .slice(0, 8);
  }, [tree, searchQuery]);

  const jumpToPerson = useCallback(
    (person: PersonDTO) => {
      setSelectedPersonId(person.id);
      setSearchQuery("");
      setMobileSearchOpen(false);
      const node = tree?.nodes.find((n) => n.id === person.id);
      if (node) {
        const nodeData =
          node.type === "personNode" ? (node.data as TreePersonNodeData) : undefined;
        const halfW = (nodeData?.cardWidth ?? 152) / 2;
        const halfH = (nodeData?.cardHeight ?? 176) / 2;
        const isSmall = typeof window !== "undefined" && window.innerWidth < 640;
        setCenter(node.position.x + halfW, node.position.y + halfH + (isSmall ? 60 : 0), {
          zoom: isSmall ? 0.82 : 1.0,
          duration: 500,
        });
      }
    },
    [tree, setCenter]
  );

  const openModal = (
    mode: SuggestModalMode,
    anchor?: PersonDTO | null,
    role: RelationRoleOption = "CHILD"
  ) => {
    setModalMode(mode);
    setModalAnchor(anchor ?? null);
    setModalRole(role);
    setModalOpen(true);
  };

  return (
    <div className="flex flex-col h-[100dvh] w-screen overflow-hidden bg-[#F9DAE9]">
      {/* Top Heritage Navigation Bar */}
      <header className="relative z-30 bg-heritage-900 text-parchment-50 border-b-2 border-gold-500 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 shadow-md">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-gold-500/15 border border-gold-500/60 flex items-center justify-center text-gold-400 shrink-0">
            <Crown className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-serif text-base sm:text-lg font-semibold leading-tight truncate">
              Our Family Tree
            </h1>
            <p className="text-[11px] text-gold-400/95 truncate">
              1st Generation: <strong>Lachamaiah + Shivamma</strong>
            </p>
          </div>
        </div>

        {/* Search Input (Desktop) */}
        <div className="relative hidden lg:block w-56 xl:w-64">
          <Search className="h-4 w-4 text-parchment-200/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find a family member..."
            className="w-full rounded-lg bg-white/10 border border-white/20 pl-9 pr-8 py-1.5 text-sm text-parchment-50 placeholder:text-parchment-200/55 focus:bg-white/15 focus:border-gold-400 focus:outline-none transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-parchment-200/70 hover:text-white"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {searchResults.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 rounded-xl bg-white border border-parchment-300 shadow-floating overflow-hidden z-50 text-heritage-900">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => jumpToPerson(p)}
                  className="w-full px-3.5 py-2 text-left hover:bg-parchment-100 flex items-center justify-between gap-2 text-sm border-b border-parchment-200/70 last:border-b-0"
                >
                  <span className="font-semibold break-words leading-snug">
                    {formatPersonFullName(p)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Search Toggle (Phones & Tablets) */}
          <button
            type="button"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            aria-label="Search family member"
            className="lg:hidden inline-flex items-center justify-center rounded-lg border border-parchment-200/25 bg-white/10 p-2 text-parchment-50 hover:bg-white/20 transition"
          >
            {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>

          {!editMode ? (
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className="btn-gold text-xs sm:text-sm py-1.5 px-3 sm:px-4"
            >
              <Pencil className="h-4 w-4" />
              <span>Edit</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openModal("ADD_PERSON", selectedPerson)}
                className="btn-gold text-xs sm:text-sm py-1.5 px-2.5 sm:px-3.5"
              >
                <UserPlus className="h-4 w-4" />
                <span className="hidden sm:inline">Add Family Member</span>
                <span className="sm:hidden">Add</span>
              </button>
              <button
                type="button"
                disabled={drafts.length === 0}
                onClick={() => setSaveModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed transition"
              >
                <Save className="h-4 w-4" />
                <span>
                  Save{drafts.length > 0 ? ` (${drafts.length})` : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={handleExitEditMode}
                className="inline-flex items-center justify-center rounded-lg border border-parchment-200/30 bg-white/10 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-parchment-50 hover:bg-white/20 transition"
              >
                Cancel
              </button>
            </>
          )}

          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-lg border border-parchment-200/25 bg-white/10 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium text-parchment-50 hover:bg-white/20 transition"
          >
            <ShieldCheck className="h-4 w-4 text-gold-400" />
            <span className="hidden sm:inline">Admin</span>
          </Link>
        </div>
      </header>

      {/* Collapsible Search Bar for Phones & Tablets */}
      {mobileSearchOpen && (
        <div className="lg:hidden relative z-30 bg-heritage-800 border-b border-gold-500/50 px-3 py-2 shrink-0">
          <div className="relative">
            <Search className="h-4 w-4 text-parchment-200/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any family member..."
              className="w-full rounded-lg bg-white/15 border border-white/25 pl-9 pr-8 py-2 text-sm text-parchment-50 placeholder:text-parchment-200/60 focus:bg-white/20 focus:border-gold-400 focus:outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-parchment-200/80 hover:text-white p-1"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {searchResults.length > 0 && (
            <div className="mt-1.5 max-h-60 overflow-y-auto rounded-xl bg-white border border-parchment-300 shadow-floating text-heritage-900">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => jumpToPerson(p)}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-parchment-100 active:bg-parchment-200 flex items-center justify-between gap-2 text-sm border-b border-parchment-200/70 last:border-b-0"
                >
                  <span className="font-semibold break-words leading-snug">
                    {formatPersonFullName(p)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Mode Hint Banner */}
      {editMode && (
        <div className="bg-amber-50 border-b border-amber-300 px-4 py-1.5 text-center text-xs text-amber-900 font-medium shrink-0">
          Edit Mode Active — Click any person to edit their name/photo, delete them, or add Wife, Husband, Child, Sibling, or Parent. Click{" "}
          <strong>Save{drafts.length > 0 ? ` (${drafts.length})` : ""}</strong> when done to send for approval.
        </div>
      )}

      {/* Main Interactive Tree Canvas */}
      <main ref={containerRef} className="relative flex-1 w-full overflow-hidden bg-[#F9DAE9]">
        <StarfieldBackground />

        {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#F9DAE9]/90 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-heritage-700" />
            <p className="font-serif text-base text-heritage-800">
              Loading Our Family Tree...
            </p>
          </div>
        )}

        {error && !loading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#F9DAE9] p-4">
            <div className="max-w-md w-full rounded-2xl border border-crimson-600/30 bg-white p-6 text-center shadow-card space-y-3">
              <AlertCircle className="h-10 w-10 text-crimson-600 mx-auto" />
              <h2 className="font-serif text-xl font-semibold text-heritage-900">
                Could Not Load Family Tree
              </h2>
              <p className="text-sm text-heritage-900/75 leading-relaxed">{error}</p>
              <button type="button" onClick={() => loadTree(false)} className="btn-primary">
                Retry Loading Tree
              </button>
            </div>
          </div>
        )}

        {tree && !error && (
          <ReactFlow
            className="relative z-10"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            minZoom={0.06}
            maxZoom={2.2}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={true}
            panOnDrag={true}
            panOnScroll={false}
            zoomOnScroll={true}
            zoomOnPinch={true}
            zoomOnDoubleClick={true}
            onNodeClick={(_event, node) => {
              if (node.type === "personNode") {
                setSelectedPersonId(node.id);
              }
            }}
            onPaneClick={() => setSelectedPersonId(null)}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={28}
              size={1}
              color="rgba(212, 163, 186, 0.42)"
            />
            <Controls showInteractive={false} position="bottom-left" />
            {showMinimap && (
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                nodeColor={(node) => {
                  if (node.type === "unionNode") return "#B8903D";
                  const data = node.data as TreePersonNodeData;
                  if (data?.person?.isRootAncestor) return "#172A24";
                  if (data?.person?.gender === "FEMALE") return "#A45071";
                  if (data?.person?.gender === "MALE") return "#356152";
                  return "#8B7580";
                }}
              />
            )}
          </ReactFlow>
        )}

        {/* Floating Navigation */}
        {tree && !error && (
          <div className="absolute top-2.5 left-2.5 right-2.5 sm:top-4 sm:left-4 sm:right-auto z-20 flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-none">
            <button
              type="button"
              onClick={handleBackToFirstGen}
              className="pointer-events-auto inline-flex items-center gap-1.5 sm:gap-2 rounded-full bg-heritage-900 text-parchment-50 border border-gold-500 px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold shadow-floating hover:bg-heritage-800 active:scale-[0.99] transition"
            >
              <Compass className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-gold-400" />
              <span className="hidden sm:inline">Back to First Generation</span>
              <span className="sm:hidden">First Gen</span>
            </button>

            <button
              type="button"
              onClick={handleFitEntireTree}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/95 text-heritage-900 border border-[#DFB6CA] px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold shadow-card hover:bg-white active:scale-[0.99] transition"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Fit All</span>
              <span className="sm:hidden">Fit</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMinimap((prev) => !prev)}
              className="pointer-events-auto hidden md:inline-flex items-center gap-1.5 rounded-full bg-white/95 text-heritage-900 border border-[#DFB6CA] px-3 py-2 text-xs font-semibold shadow-card hover:bg-white transition"
            >
              <MapIcon className="h-3.5 w-3.5" />
              {showMinimap ? "Hide Map" : "Mini Map"}
            </button>

            <div className="pointer-events-auto inline-flex items-center gap-2.5 sm:gap-3 rounded-full bg-white/95 text-heritage-900 border border-[#DFB6CA] px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[10px] sm:text-[11px] font-semibold shadow-card">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-[3px] border-2 border-[#7DA193] bg-[#E2ECE7]" />
                Male
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full border-2 border-[#CE8BA5] bg-[#FBEBF1]" />
                Female
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[#7A3F58]">
                <span className="inline-block w-4 border-t-2 border-dashed border-[#9A4E6C]" />
                In-Law / Wife&apos;s Family
              </span>
            </div>
          </div>
        )}

        <PersonDrawer
          person={selectedPerson}
          editMode={editMode}
          branchPath={selectedBranchPath}
          people={tree?.people ?? []}
          relationships={tree?.relationships ?? []}
          onClose={() => setSelectedPersonId(null)}
          onSelectPerson={jumpToPerson}
          onSuggestEdit={(p) => openModal("EDIT_PERSON", p)}
          onQuickAddRelative={(p, role) => openModal("ADD_PERSON", p, role)}
          onManageRelationships={(p) => openModal("RELATIONSHIPS", p)}
          onDeletePerson={handleDeletePerson}
        />

        <SuggestChangeModal
          open={modalOpen}
          initialMode={modalMode}
          people={tree?.people ?? []}
          relationships={tree?.relationships ?? []}
          initialAnchorPerson={modalAnchor}
          initialRelationRole={modalRole}
          onStageOperation={handleStageOperation}
          onClose={() => setModalOpen(false)}
        />

        <SaveDraftModal
          open={saveModalOpen}
          items={drafts.map((d) => ({ id: d.id, label: d.label }))}
          onRemoveItem={handleRemoveDraft}
          onClose={() => setSaveModalOpen(false)}
          onSubmitBatch={handleSubmitBatch}
        />
      </main>

      <SiteFooter />
    </div>
  );
}

export function FamilyTreeCanvas() {
  return (
    <ReactFlowProvider>
      <FamilyTreeInner />
    </ReactFlowProvider>
  );
}
