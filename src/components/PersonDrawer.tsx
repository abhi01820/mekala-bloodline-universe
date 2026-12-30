"use client";

import React, { useEffect, useState } from "react";
import { Camera, Heart, Link2, Trash2, UserPlus, Users, X } from "lucide-react";
import type { PersonDTO, RelationshipDTO } from "@/lib/types";
import {
  cn,
  formatPersonFullName,
  getInitials,
  getPersonNameParts,
} from "@/lib/utils";

interface PersonDrawerProps {
  person: PersonDTO | null;
  editMode: boolean;
  branchPath: string;
  people: PersonDTO[];
  relationships: RelationshipDTO[];
  onClose: () => void;
  onSelectPerson: (person: PersonDTO) => void;
  onSuggestEdit: (person: PersonDTO) => void;
  onQuickAddRelative: (
    anchorPerson: PersonDTO,
    role: "CHILD" | "WIFE" | "HUSBAND" | "PARENT" | "SIBLING"
  ) => void;
  onManageRelationships: (person: PersonDTO) => void;
  onDeletePerson: (person: PersonDTO) => void;
}

export function PersonDrawer({
  person,
  editMode,
  people,
  relationships,
  onClose,
  onSelectPerson,
  onSuggestEdit,
  onQuickAddRelative,
  onManageRelationships,
  onDeletePerson,
}: PersonDrawerProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [person?.id, editMode]);

  if (!person) return null;

  const personMap = new Map(people.map((p) => [p.id, p]));

  const parents = relationships
    .filter((r) => r.type === "PARENT_CHILD" && r.toPersonId === person.id)
    .map((r) => personMap.get(r.fromPersonId))
    .filter((p): p is PersonDTO => Boolean(p));

  const children = relationships
    .filter((r) => r.type === "PARENT_CHILD" && r.fromPersonId === person.id)
    .map((r) => personMap.get(r.toPersonId))
    .filter((p): p is PersonDTO => Boolean(p));

  const spouses = relationships
    .filter(
      (r) =>
        r.type === "SPOUSE" &&
        (r.fromPersonId === person.id || r.toPersonId === person.id)
    )
    .map((r) =>
      personMap.get(r.fromPersonId === person.id ? r.toPersonId : r.fromPersonId)
    )
    .filter((p): p is PersonDTO => Boolean(p));

  const siblingIds = new Set(
    relationships
      .filter(
        (r) =>
          r.type === "SIBLING" &&
          (r.fromPersonId === person.id || r.toPersonId === person.id)
      )
      .map((r) => (r.fromPersonId === person.id ? r.toPersonId : r.fromPersonId))
  );

  const myParentIds = new Set(parents.map((p) => p.id));
  if (myParentIds.size > 0) {
    for (const r of relationships) {
      if (
        r.type === "PARENT_CHILD" &&
        myParentIds.has(r.fromPersonId) &&
        r.toPersonId !== person.id
      ) {
        siblingIds.add(r.toPersonId);
      }
    }
  }

  const siblings = Array.from(siblingIds)
    .map((id) => personMap.get(id))
    .filter((p): p is PersonDTO => Boolean(p));

  const renderGroup = (title: string, items: PersonDTO[]) => {
    if (items.length === 0) return null;
    return (
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-heritage-900/50 mb-1.5">
          {title}
        </div>
        <div className="space-y-1.5">
          {items.map((relPerson) => {
            const relAvatarShape =
              relPerson.gender === "MALE"
                ? "rounded-md"
                : relPerson.gender === "FEMALE"
                  ? "rounded-full"
                  : "rounded-lg";
            return (
              <button
                key={relPerson.id}
                type="button"
                onClick={() => onSelectPerson(relPerson)}
                className="w-full flex items-center gap-2.5 rounded-xl border border-parchment-200 bg-white px-2.5 py-2 text-left hover:border-heritage-500 transition"
              >
                {relPerson.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={relPerson.photoUrl}
                    alt={formatPersonFullName(relPerson)}
                    className={cn(
                      "h-8 w-8 object-cover shrink-0 border border-parchment-300",
                      relAvatarShape
                    )}
                  />
                ) : (
                  <div
                    className={cn(
                      "h-8 w-8 flex items-center justify-center text-xs font-serif font-bold shrink-0",
                      relAvatarShape,
                      relPerson.gender === "FEMALE"
                        ? "bg-[#FBEBF1] text-[#8E3F5E]"
                        : relPerson.gender === "MALE"
                          ? "bg-[#E2ECE7] text-heritage-800"
                          : "bg-parchment-200 text-heritage-800"
                    )}
                  >
                    {getInitials(relPerson.displayName, relPerson.lastName)}
                  </div>
                )}
                <span className="text-sm font-medium text-heritage-900 break-words leading-snug">
                  {formatPersonFullName(relPerson)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="Member Actions"
      className="fixed z-40 bg-parchment-50 shadow-2xl flex flex-col max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:max-h-[82dvh] max-sm:rounded-t-3xl max-sm:border-t max-sm:border-parchment-300 max-sm:pb-[env(safe-area-inset-bottom)] sm:inset-y-0 sm:right-0 sm:w-[340px] sm:max-w-[340px] sm:border-l sm:border-parchment-300"
    >
      {/* Mobile drag-handle indicator */}
      <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <div className="h-1 w-10 rounded-full bg-heritage-900/20" />
      </div>

      <button
        type="button"
        onClick={onClose}
        className="absolute top-3 right-3 rounded-lg p-2 text-heritage-900/60 hover:bg-parchment-200 hover:text-heritage-900 transition"
        aria-label="Close"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Photo & Name */}
      {(() => {
        const { surname, givenName } = getPersonNameParts(person);
        const fullName = formatPersonFullName(person);
        return (
            <div className="flex flex-col items-center text-center px-5 pt-4 sm:pt-7 pb-4 sm:pb-5 border-b border-parchment-200 bg-white shrink-0">
            {person.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={person.photoUrl}
                alt={fullName}
                className={cn(
                  "h-24 w-24 sm:h-32 sm:w-32 object-cover border-[3px]",
                  person.gender === "MALE"
                    ? "rounded-xl"
                    : person.gender === "FEMALE"
                      ? "rounded-full"
                      : "rounded-2xl",
                  person.isRootAncestor
                    ? "border-gold-500"
                    : person.gender === "FEMALE"
                      ? "border-[#CE8BA5]"
                      : person.gender === "MALE"
                        ? "border-[#7DA193]"
                        : "border-[#CBB3BF]"
                )}
              />
            ) : (
              <div
                className={cn(
                  "h-24 w-24 sm:h-32 sm:w-32 flex items-center justify-center font-serif font-bold text-2xl sm:text-3xl border-[3px]",
                  person.gender === "MALE"
                    ? "rounded-xl"
                    : person.gender === "FEMALE"
                      ? "rounded-full"
                      : "rounded-2xl",
                  person.isRootAncestor
                    ? "bg-heritage-900 text-gold-400 border-gold-500"
                    : person.gender === "FEMALE"
                      ? "bg-[#FBEBF1] text-[#8E3F5E] border-[#CE8BA5]"
                      : person.gender === "MALE"
                        ? "bg-[#E2ECE7] text-heritage-800 border-[#7DA193]"
                        : "bg-[#F1E8ED] text-[#5C4953] border-[#CBB3BF]"
                )}
              >
                {getInitials(givenName, surname)}
              </div>
            )}
            <div className="mt-3">
              {surname && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-heritage-700/80">
                  {surname}
                </div>
              )}
              <h2 className="font-serif text-xl font-semibold text-heritage-900 leading-snug break-words">
                {givenName}
              </h2>
            </div>
          </div>
        );
      })()}

      {/* Actions */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {editMode && (
          <>
            <button
              type="button"
              onClick={() => onSuggestEdit(person)}
              className="btn-primary w-full py-2.5 text-sm"
            >
              <Camera className="h-4 w-4" />
              Edit Name / Photo
            </button>

            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-heritage-900/55">
                Connect New Relationship
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onQuickAddRelative(person, "WIFE")}
                  className="btn-secondary text-xs py-2"
                >
                  <Heart className="h-3.5 w-3.5" />
                  Add Wife
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAddRelative(person, "HUSBAND")}
                  className="btn-secondary text-xs py-2"
                >
                  <Heart className="h-3.5 w-3.5" />
                  Add Husband
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAddRelative(person, "CHILD")}
                  className="btn-secondary text-xs py-2"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Child
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAddRelative(person, "SIBLING")}
                  className="btn-secondary text-xs py-2"
                >
                  <Users className="h-3.5 w-3.5" />
                  Add Sibling
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAddRelative(person, "PARENT")}
                  className="btn-secondary text-xs py-2 col-span-2"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Parent
                </button>
              </div>
              <button
                type="button"
                onClick={() => onManageRelationships(person)}
                className="btn-secondary w-full text-xs py-2"
              >
                <Link2 className="h-3.5 w-3.5" />
                Link or Remove Existing Relationship
              </button>

              {!person.isRootAncestor && (
                <div className="pt-2 border-t border-parchment-200">
                  {confirmDelete ? (
                    <div className="rounded-xl border border-crimson-600/35 bg-red-50 p-3 space-y-2.5">
                      <p className="text-xs text-crimson-700 leading-relaxed">
                        Remove <strong>{formatPersonFullName(person)}</strong> from the family tree?
                        {parents.length + children.length + spouses.length + siblings.length > 0 &&
                          " Their connected relationship lines will also be removed."}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="btn-secondary flex-1 text-xs py-1.5"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDelete(false);
                            onDeletePerson(person);
                          }}
                          className="btn-danger flex-1 text-xs py-1.5"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-crimson-600/35 bg-red-50/70 px-3 py-2 text-xs font-semibold text-crimson-700 hover:bg-red-100 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Member
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Simple Linked Relatives */}
        <div className={cn("space-y-3", editMode && "pt-2 border-t border-parchment-200")}>
          {renderGroup("Wife / Husband", spouses)}
          {renderGroup("Parents", parents)}
          {renderGroup("Children", children)}
          {renderGroup("Siblings", siblings)}
        </div>

        <p className="text-[11px] text-center text-heritage-900/50">
          {editMode
            ? "Changes stay in your draft until you click Save in the top bar."
            : "Click Edit in the top bar to edit names, update photos, delete members, or add relationships."}
        </p>
      </div>
    </aside>
  );
}
