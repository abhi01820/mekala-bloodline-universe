import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ChangeRequestTypeValue, GenderValue, RelationshipTypeValue } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const FAMILY_SURNAME = "Mekala";

export function makeNormalizedKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Splits a person record into its actual surname (if any) and given name,
 * without inventing or duplicating a surname.
 */
export function getPersonNameParts(person: {
  firstName?: string | null;
  lastName?: string | null;
  displayName: string;
}): { surname: string; givenName: string } {
  const rawDisplay = person.displayName.trim().replace(/\s+/g, " ");
  const rawLast = (person.lastName ?? "").trim().replace(/\s+/g, " ");
  const rawFirst = (person.firstName ?? "").trim().replace(/\s+/g, " ");

  if (!rawLast) {
    return { surname: "", givenName: rawDisplay || rawFirst };
  }

  // Escape regex characters in surname
  const escaped = rawLast.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const surnameRegex = new RegExp(`(^|\\s+)${escaped}(\\s+|$)`, "i");

  // If displayName ends with lastName only because old seed split a multi-word name
  // (e.g. firstName="Swarna", lastName="Latha (Kamala)"), treat displayName as givenName
  // when firstName is strictly shorter than displayName without lastName.
  if (rawDisplay && surnameRegex.test(rawDisplay)) {
    const stripped = rawDisplay.replace(surnameRegex, " ").replace(/\s+/g, " ").trim();
    if (stripped) {
      return { surname: rawLast, givenName: stripped };
    }
  }

  return { surname: rawLast, givenName: rawDisplay || rawFirst };
}

/**
 * Formats a person's full display label including their actual surname (if set).
 */
export function formatPersonFullName(person: {
  firstName?: string | null;
  lastName?: string | null;
  displayName: string;
}): string {
  const { surname, givenName } = getPersonNameParts(person);
  if (!surname) return givenName;
  if (!givenName) return surname;
  return `${surname} ${givenName}`;
}

export function getInitials(name: string, surname?: string | null): string {
  let clean = name.replace(/\(.*?\)/g, "").trim();
  if (surname?.trim()) {
    const escaped = surname.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    clean = clean
      .replace(new RegExp(`(^|\\s+)${escaped}(\\s+|$)`, "gi"), " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const source = clean || name.replace(/\(.*?\)/g, "").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatYearSpan(
  birthYear: number | null | undefined,
  deathYear: number | null | undefined,
  isLiving: boolean
): string {
  if (birthYear && deathYear) return `${birthYear} – ${deathYear}`;
  if (birthYear && isLiving) return `b. ${birthYear}`;
  if (birthYear && !isLiving) return `b. ${birthYear}`;
  if (!birthYear && deathYear) return `d. ${deathYear}`;
  return isLiving ? "Living" : "Heritage Ancestor";
}

export function formatGenderLabel(gender: GenderValue): string {
  switch (gender) {
    case "MALE":
      return "Male";
    case "FEMALE":
      return "Female";
    case "OTHER":
      return "Other";
    default:
      return "Not specified";
  }
}

export function formatRequestTypeLabel(type: ChangeRequestTypeValue): string {
  switch (type) {
    case "ADD_PERSON":
      return "New Family Member";
    case "EDIT_PERSON":
      return "Profile Edit";
    case "ADD_RELATIONSHIP":
      return "New Relationship";
    case "EDIT_RELATIONSHIP":
      return "Edit Relationship";
    case "REMOVE_RELATIONSHIP":
      return "Remove Relationship";
    case "BATCH_UPDATE":
      return "Family Tree Updates";
  }
}

export function formatRelationshipLabel(type: RelationshipTypeValue): string {
  switch (type) {
    case "PARENT_CHILD":
      return "Parent → Child";
    case "SPOUSE":
      return "Wife / Husband";
    case "SIBLING":
      return "Sibling";
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatDisplayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function canonicalPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}
