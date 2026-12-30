"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Link2,
  Loader2,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import type {
  BatchOperation,
  GenderValue,
  PersonDTO,
  RelationshipDTO,
  RelationshipTypeValue,
} from "@/lib/types";
import {
  cn,
  formatPersonFullName,
  formatRelationshipLabel,
  getInitials,
  getPersonNameParts,
} from "@/lib/utils";

const MAX_CLIENT_UPLOAD_BYTES = 550 * 1024; // Keep well under Redis 1 MB REST payload limit
const MAX_PORTRAIT_DIMENSION = 640;

async function compressImageForUpload(file: File): Promise<File> {
  // Keep small animated GIFs or already-tiny images untouched
  if (file.type === "image/gif" && file.size <= MAX_CLIENT_UPLOAD_BYTES) {
    return file;
  }
  if (
    (file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp") &&
    file.size <= 220 * 1024
  ) {
    return file;
  }

  return new Promise<File>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(
          1,
          MAX_PORTRAIT_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
        );
        const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
        const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }
        // Fill white backdrop so transparent PNGs convert cleanly to JPEG
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const tryEncode = (qualityIndex: number) => {
          const qualities = [0.84, 0.72, 0.6, 0.48];
          const quality = qualities[qualityIndex];
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                resolve(file);
                return;
              }
              if (blob.size <= MAX_CLIENT_UPLOAD_BYTES || qualityIndex === qualities.length - 1) {
                const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
                resolve(new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }));
              } else {
                tryEncode(qualityIndex + 1);
              }
            },
            "image/jpeg",
            quality
          );
        };
        tryEncode(0);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read this image file. Please try a JPEG, PNG, or WebP photo."));
    };
    img.src = objectUrl;
  });
}

export type SuggestModalMode = "ADD_PERSON" | "EDIT_PERSON" | "RELATIONSHIPS";
export type RelationRoleOption = "CHILD" | "WIFE" | "HUSBAND" | "PARENT" | "SIBLING";

interface SuggestChangeModalProps {
  open: boolean;
  initialMode: SuggestModalMode;
  people: PersonDTO[];
  relationships: RelationshipDTO[];
  initialAnchorPerson?: PersonDTO | null;
  initialRelationRole?: RelationRoleOption;
  onStageOperation: (op: BatchOperation, summaryLabel: string) => void;
  onClose: () => void;
}

export function SuggestChangeModal({
  open,
  initialMode,
  people,
  relationships,
  initialAnchorPerson,
  initialRelationRole = "CHILD",
  onStageOperation,
  onClose,
}: SuggestChangeModalProps) {
  const [mode, setMode] = useState<SuggestModalMode>(initialMode);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [surname, setSurname] = useState("");
  const [givenName, setGivenName] = useState("");
  const [gender, setGender] = useState<GenderValue>("UNKNOWN");
  const [photoUrl, setPhotoUrl] = useState("");
  const [anchorPersonId, setAnchorPersonId] = useState("");
  const [relationRole, setRelationRole] = useState<RelationRoleOption>(
    initialRelationRole
  );
  const [secondaryParentId, setSecondaryParentId] = useState("");
  const [editPersonId, setEditPersonId] = useState("");

  // Relationship tab
  const [relAction, setRelAction] = useState<"ADD" | "REMOVE">("ADD");
  const [relType, setRelType] = useState<RelationshipTypeValue>("PARENT_CHILD");
  const [relFromId, setRelFromId] = useState("");
  const [relToId, setRelToId] = useState("");
  const [removeRelId, setRemoveRelId] = useState("");

  const sortedPeople = useMemo(
    () =>
      [...people].sort((a, b) => {
        if (a.isRootAncestor !== b.isRootAncestor) return a.isRootAncestor ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      }),
    [people]
  );

  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const spousesOfAnchor = useMemo(() => {
    if (!anchorPersonId) return [];
    return relationships
      .filter(
        (r) =>
          r.type === "SPOUSE" &&
          (r.fromPersonId === anchorPersonId || r.toPersonId === anchorPersonId)
      )
      .map((r) =>
        personMap.get(r.fromPersonId === anchorPersonId ? r.toPersonId : r.fromPersonId)
      )
      .filter((p): p is PersonDTO => Boolean(p));
  }, [anchorPersonId, relationships, personMap]);

  const populateEditFields = (person: PersonDTO) => {
    const parts = getPersonNameParts(person);
    setEditPersonId(person.id);
    setSurname(parts.surname);
    setGivenName(parts.givenName);
    setGender(person.gender);
    setPhotoUrl(person.photoUrl || "");
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode(initialMode);
    setRelationRole(initialRelationRole);

    const defaultAnchorId =
      initialAnchorPerson?.id ||
      sortedPeople.find((p) => p.isRootAncestor)?.id ||
      sortedPeople[0]?.id ||
      "";
    setAnchorPersonId(defaultAnchorId);
    setRelFromId(defaultAnchorId);

    if (initialMode === "EDIT_PERSON" && initialAnchorPerson) {
      populateEditFields(initialAnchorPerson);
    } else if (initialMode === "ADD_PERSON") {
      setSurname("");
      setGivenName("");
      setGender(
        initialRelationRole === "WIFE"
          ? "FEMALE"
          : initialRelationRole === "HUSBAND"
            ? "MALE"
            : "UNKNOWN"
      );
      setPhotoUrl("");
      setSecondaryParentId("");
    } else if (initialMode === "RELATIONSHIPS") {
      setRelAction("ADD");
      setRelToId("");
      setRemoveRelId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode, initialAnchorPerson, initialRelationRole]);

  useEffect(() => {
    if (mode === "ADD_PERSON" && relationRole === "CHILD") {
      if (spousesOfAnchor.length === 1) {
        setSecondaryParentId(spousesOfAnchor[0].id);
      } else if (!spousesOfAnchor.some((s) => s.id === secondaryParentId)) {
        setSecondaryParentId("");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorPersonId, relationRole, mode]);

  if (!open) return null;

  const handlePhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    setError(null);
    try {
      const prepared = await compressImageForUpload(file);
      const fd = new FormData();
      fd.append("file", prepared);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const rawText = await res.text();
      let data: { url?: string; error?: string } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
      if (!res.ok || !data.url) {
        throw new Error(data.error || `Upload failed (${res.status}).`);
      }
      setPhotoUrl(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "ADD_PERSON") {
      const cleanName = givenName.trim().replace(/\s+/g, " ");
      const cleanSurname = surname.trim().replace(/\s+/g, " ");
      if (!cleanName) {
        setError("Please enter the person's name.");
        return;
      }
      const backendRole =
        relationRole === "WIFE" || relationRole === "HUSBAND" ? "SPOUSE" : relationRole;
      const finalGender: GenderValue =
        gender !== "UNKNOWN"
          ? gender
          : relationRole === "WIFE"
            ? "FEMALE"
            : relationRole === "HUSBAND"
              ? "MALE"
              : "UNKNOWN";
      const labelWithSurname = cleanSurname ? `${cleanSurname} ${cleanName}` : cleanName;
      const tempId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const anchorPerson = personMap.get(anchorPersonId);
      const anchorName = anchorPerson ? formatPersonFullName(anchorPerson) : undefined;
      const secondPerson = secondaryParentId ? personMap.get(secondaryParentId) : undefined;
      const secondName = secondPerson ? formatPersonFullName(secondPerson) : null;

      let relDesc = "Unlinked";
      if (anchorName) {
        if (relationRole === "WIFE") relDesc = `Wife of ${anchorName}`;
        else if (relationRole === "HUSBAND") relDesc = `Husband of ${anchorName}`;
        else if (relationRole === "CHILD")
          relDesc = secondName
            ? `Child of ${anchorName} & ${secondName}`
            : `Child of ${anchorName}`;
        else if (relationRole === "SIBLING") relDesc = `Sibling of ${anchorName}`;
        else if (relationRole === "PARENT") relDesc = `Parent of ${anchorName}`;
      }

      onStageOperation(
        {
          kind: "ADD_PERSON",
          tempId,
          person: {
            firstName: cleanName,
            lastName: cleanSurname,
            displayName: cleanName,
            gender: finalGender,
            isLiving: true,
            photoUrl: photoUrl.trim() || null,
          },
          connection: anchorPersonId
            ? {
                relatedPersonId: anchorPersonId,
                relationRole: backendRole,
                secondaryParentId:
                  relationRole === "CHILD" && secondaryParentId
                    ? secondaryParentId
                    : null,
              }
            : null,
        },
        `Add ${labelWithSurname} (${relDesc})`
      );
      onClose();
    } else if (mode === "EDIT_PERSON") {
      if (!editPersonId) {
        setError("Please choose a person to update.");
        return;
      }
      const cleanName = givenName.trim().replace(/\s+/g, " ");
      const cleanSurname = surname.trim().replace(/\s+/g, " ");
      if (!cleanName) {
        setError("Name cannot be empty.");
        return;
      }
      const existing = personMap.get(editPersonId);
      const existingParts = existing ? getPersonNameParts(existing) : { surname: "", givenName: "" };
      const nextPhoto = photoUrl.trim() || null;

      const changedParts: string[] = [];
      if (existing && existingParts.surname !== cleanSurname) {
        changedParts.push(cleanSurname ? `surname → ${cleanSurname}` : "removed surname");
      }
      if (existing && existingParts.givenName !== cleanName) {
        changedParts.push(`name → ${cleanName}`);
      }
      if (existing && existing.gender !== gender) {
        changedParts.push(`gender → ${gender.toLowerCase()}`);
      }
      if (existing && (existing.photoUrl || null) !== nextPhoto) {
        changedParts.push(nextPhoto ? "new photo" : "removed photo");
      }
      if (changedParts.length === 0) {
        setError("No changes made yet.");
        return;
      }

      const existingLabel = existing ? formatPersonFullName(existing) : cleanName;
      onStageOperation(
        {
          kind: "EDIT_PERSON",
          personId: editPersonId,
          updates: {
            firstName: cleanName,
            lastName: cleanSurname,
            displayName: cleanName,
            gender,
            photoUrl: nextPhoto,
          },
        },
        `Update ${existingLabel}: ${changedParts.join(", ")}`
      );
      onClose();
    } else if (relAction === "ADD") {
      if (!relFromId || !relToId) {
        setError("Please select both family members.");
        return;
      }
      if (relFromId === relToId) {
        setError("Please choose two different people.");
        return;
      }
      const fromP = personMap.get(relFromId);
      const toP = personMap.get(relToId);
      const fromName = fromP ? formatPersonFullName(fromP) : "Person";
      const toName = toP ? formatPersonFullName(toP) : "Person";
      onStageOperation(
        {
          kind: "ADD_RELATIONSHIP",
          type: relType,
          fromPersonId: relFromId,
          toPersonId: relToId,
        },
        `Link ${fromName} — ${formatRelationshipLabel(relType)} — ${toName}`
      );
      onClose();
    } else {
      if (!removeRelId) {
        setError("Please select the relationship to remove.");
        return;
      }
      const rel = relationships.find((r) => r.id === removeRelId);
      const fromP = rel ? personMap.get(rel.fromPersonId) : undefined;
      const toP = rel ? personMap.get(rel.toPersonId) : undefined;
      const fromName = fromP ? formatPersonFullName(fromP) : "?";
      const toName = toP ? formatPersonFullName(toP) : "?";
      onStageOperation(
        {
          kind: "REMOVE_RELATIONSHIP",
          relationshipId: removeRelId,
        },
        `Remove link: ${fromName} — ${rel ? formatRelationshipLabel(rel.type) : ""} — ${toName}`
      );
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-heritage-900/50 backdrop-blur-[2px] p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[94dvh] rounded-2xl bg-parchment-50 border border-parchment-300 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-heritage-900 text-parchment-50 border-b-2 border-gold-500">
          <h2 className="font-serif text-lg font-semibold">
            {mode === "EDIT_PERSON"
              ? "Update Photo / Name"
              : mode === "ADD_PERSON"
                ? "Add Family Member"
                : "Connect Relationship"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/10 transition"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          {/* Tabs */}
          <div className="flex border-b border-parchment-300 bg-parchment-100 px-3 pt-2 gap-1">
            <button
              type="button"
              onClick={() => {
                setMode("EDIT_PERSON");
                setError(null);
                const current =
                  personMap.get(editPersonId) || initialAnchorPerson || sortedPeople[0];
                if (current) populateEditFields(current);
              }}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition",
                mode === "EDIT_PERSON"
                  ? "bg-parchment-50 text-heritage-900 border-gold-500"
                  : "text-heritage-900/60 border-transparent hover:text-heritage-900"
              )}
            >
              <Camera className="h-3.5 w-3.5" />
              Photo / Name
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("ADD_PERSON");
                setError(null);
                if (!anchorPersonId) {
                  setAnchorPersonId(
                    initialAnchorPerson?.id ||
                      editPersonId ||
                      sortedPeople.find((p) => p.isRootAncestor)?.id ||
                      sortedPeople[0]?.id ||
                      ""
                  );
                }
              }}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition",
                mode === "ADD_PERSON"
                  ? "bg-parchment-50 text-heritage-900 border-gold-500"
                  : "text-heritage-900/60 border-transparent hover:text-heritage-900"
              )}
            >
              <UserPlus className="h-3.5 w-3.5" />
              New Member
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("RELATIONSHIPS");
                setError(null);
              }}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition",
                mode === "RELATIONSHIPS"
                  ? "bg-parchment-50 text-heritage-900 border-gold-500"
                  : "text-heritage-900/60 border-transparent hover:text-heritage-900"
              )}
            >
              <Link2 className="h-3.5 w-3.5" />
              Link
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {error && (
              <div className="rounded-xl border border-crimson-600/30 bg-red-50 px-3 py-2 text-xs text-crimson-700 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {(mode === "EDIT_PERSON" || mode === "ADD_PERSON") && (
              <>
                <div className="flex flex-col items-center gap-2.5">
                  {photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoUrl}
                      alt="Preview"
                      className={cn(
                        "h-28 w-28 object-cover border-[3px]",
                        gender === "MALE"
                          ? "rounded-xl border-[#7DA193]"
                          : gender === "FEMALE"
                            ? "rounded-full border-[#CE8BA5]"
                            : "rounded-2xl border-gold-500"
                      )}
                    />
                  ) : (
                    <div
                      className={cn(
                        "h-28 w-28 border-[3px] flex items-center justify-center font-serif text-2xl font-bold",
                        gender === "MALE"
                          ? "rounded-xl bg-[#E2ECE7] text-heritage-800 border-[#7DA193]"
                          : gender === "FEMALE"
                            ? "rounded-full bg-[#FBEBF1] text-[#8E3F5E] border-[#CE8BA5]"
                            : "rounded-2xl bg-parchment-200 text-heritage-800 border-parchment-300"
                      )}
                    >
                      {givenName ? getInitials(givenName, surname) : <Camera className="h-7 w-7 opacity-50" />}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <label className="btn-secondary text-xs py-1.5 cursor-pointer">
                      {uploadingPhoto ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {uploadingPhoto
                        ? "Uploading..."
                        : photoUrl
                          ? "Change Photo"
                          : "Upload Photo"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingPhoto}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) handlePhotoUpload(file);
                        }}
                      />
                    </label>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl("")}
                        className="btn-secondary text-xs py-1.5 text-crimson-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-heritage-900/50 text-center">
                    Large photos are resized automatically before upload.
                  </p>
                  <input
                    type="text"
                    className="heritage-input text-xs"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder="Or paste photo URL (https://...)"
                  />
                </div>

                {mode === "EDIT_PERSON" && (
                  <div>
                    <label className="heritage-label">Person</label>
                    <select
                      className="heritage-input"
                      value={editPersonId}
                      onChange={(e) => {
                        const p = personMap.get(e.target.value);
                        if (p) populateEditFields(p);
                      }}
                    >
                      <option value="">Choose person...</option>
                      {sortedPeople.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatPersonFullName(p)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="heritage-label">Surname</label>
                    <input
                      type="text"
                      className="heritage-input"
                      value={surname}
                      onChange={(e) => setSurname(e.target.value)}
                      placeholder="e.g. Mekala (optional)"
                    />
                  </div>
                  <div>
                    <label className="heritage-label">Name *</label>
                    <input
                      type="text"
                      required
                      className="heritage-input"
                      value={givenName}
                      onChange={(e) => setGivenName(e.target.value)}
                      placeholder="Enter name"
                    />
                  </div>
                </div>

                <div>
                  <label className="heritage-label">Gender (Sets Shape)</label>
                  <select
                    className="heritage-input"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderValue)}
                  >
                    <option value="UNKNOWN">Not specified</option>
                    <option value="MALE">Male (Square)</option>
                    <option value="FEMALE">Female (Circle)</option>
                  </select>
                </div>

                {mode === "ADD_PERSON" && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="heritage-label">Relationship</label>
                        <select
                          className="heritage-input"
                          value={relationRole}
                          onChange={(e) => {
                            const nextRole = e.target.value as RelationRoleOption;
                            setRelationRole(nextRole);
                            if (nextRole === "WIFE") setGender("FEMALE");
                            else if (nextRole === "HUSBAND") setGender("MALE");
                          }}
                        >
                          <option value="CHILD">Child of</option>
                          <option value="WIFE">Wife of</option>
                          <option value="HUSBAND">Husband of</option>
                          <option value="SIBLING">Sibling of</option>
                          <option value="PARENT">Parent of</option>
                        </select>
                      </div>
                      <div>
                        <label className="heritage-label">Connected To</label>
                        <select
                          className="heritage-input"
                          value={anchorPersonId}
                          onChange={(e) => setAnchorPersonId(e.target.value)}
                        >
                          <option value="">Unlinked</option>
                          {sortedPeople.map((p) => (
                            <option key={p.id} value={p.id}>
                              {formatPersonFullName(p)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {relationRole === "CHILD" && anchorPersonId && spousesOfAnchor.length > 0 && (
                      <div>
                        <label className="heritage-label">Second Parent</label>
                        <select
                          className="heritage-input"
                          value={secondaryParentId}
                          onChange={(e) => setSecondaryParentId(e.target.value)}
                        >
                          <option value="">Only selected parent</option>
                          {spousesOfAnchor.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {formatPersonFullName(sp)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {mode === "RELATIONSHIPS" && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRelAction("ADD")}
                    className={cn(
                      "flex-1 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5",
                      relAction === "ADD"
                        ? "bg-heritage-800 text-white border-heritage-800"
                        : "bg-white text-heritage-900 border-parchment-300"
                    )}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Add Link
                  </button>
                  <button
                    type="button"
                    onClick={() => setRelAction("REMOVE")}
                    className={cn(
                      "flex-1 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5",
                      relAction === "REMOVE"
                        ? "bg-crimson-600 text-white border-crimson-600"
                        : "bg-white text-heritage-900 border-parchment-300"
                    )}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Link
                  </button>
                </div>

                {relAction === "ADD" ? (
                  <>
                    <div>
                      <label className="heritage-label">Relationship Type</label>
                      <select
                        className="heritage-input"
                        value={relType}
                        onChange={(e) => setRelType(e.target.value as RelationshipTypeValue)}
                      >
                        <option value="PARENT_CHILD">Parent → Child</option>
                        <option value="SPOUSE">Wife / Husband</option>
                        <option value="SIBLING">Sibling</option>
                      </select>
                    </div>
                    <div>
                      <label className="heritage-label">
                        {relType === "PARENT_CHILD" ? "Parent" : "First Person"}
                      </label>
                      <select
                        className="heritage-input"
                        value={relFromId}
                        onChange={(e) => setRelFromId(e.target.value)}
                      >
                        <option value="">Select person...</option>
                        {sortedPeople.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPersonFullName(p)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="heritage-label">
                        {relType === "PARENT_CHILD" ? "Child" : "Second Person"}
                      </label>
                      <select
                        className="heritage-input"
                        value={relToId}
                        onChange={(e) => setRelToId(e.target.value)}
                      >
                        <option value="">Select person...</option>
                        {sortedPeople.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPersonFullName(p)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="heritage-label">Select Relationship</label>
                    <select
                      className="heritage-input"
                      value={removeRelId}
                      onChange={(e) => setRemoveRelId(e.target.value)}
                    >
                      <option value="">Choose link...</option>
                      {relationships.map((r) => {
                        const fromP = personMap.get(r.fromPersonId);
                        const toP = personMap.get(r.toPersonId);
                        const fromName = fromP ? formatPersonFullName(fromP) : "?";
                        const toName = toP ? formatPersonFullName(toP) : "?";
                        return (
                          <option key={r.id} value={r.id}>
                            {fromName} — {formatRelationshipLabel(r.type)} — {toName}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] text-heritage-900/55 text-center pt-1">
              Click <strong>Save</strong> in the top bar when you finish all edits to send for approval.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3 bg-white border-t border-parchment-300">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadingPhoto}
              className="btn-primary"
            >
              <Check className="h-4 w-4" />
              Apply to Draft
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
