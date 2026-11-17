import { UUID_PATTERN } from "./foundation.ts";

type Contact = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: { id: string; label: string; url: string }[];
};
type Period = { startDate: string | null; endDate: string | null };
type Items = {
  experience: Period & {
    title: string | null;
    organization: string | null;
    location: string | null;
    current: boolean;
    description: string;
    highlights: string[];
  };
  education: Period & {
    qualification: string | null;
    institution: string | null;
    location: string | null;
    current: boolean;
    description: string;
  };
  skills: { name: string; level: string | null };
  languages: { name: string; level: string | null };
  certifications: {
    name: string;
    issuer: string | null;
    date: string | null;
    url: string | null;
    description: string;
  };
  projects: Period & {
    name: string;
    role: string | null;
    url: string | null;
    description: string;
    highlights: string[];
  };
  custom: { title: string | null; body: string };
};
export type CvSection = {
  [K in keyof Items]: {
    id: string;
    kind: K;
    title: string;
    items: (Items[K] & { id: string })[];
  };
}[keyof Items];
export type CvContentV1 = {
  schemaVersion: 1;
  contact: Contact;
  headline: string;
  summary: string;
  sections: CvSection[];
};

const fields = {
  experience: {
    title: "nullable",
    organization: "nullable",
    location: "nullable",
    startDate: "nullable",
    endDate: "nullable",
    current: "boolean",
    description: "string",
    highlights: "strings",
  },
  education: {
    qualification: "nullable",
    institution: "nullable",
    location: "nullable",
    startDate: "nullable",
    endDate: "nullable",
    current: "boolean",
    description: "string",
  },
  skills: { name: "name", level: "nullable" },
  languages: { name: "name", level: "nullable" },
  certifications: {
    name: "name",
    issuer: "nullable",
    date: "nullable",
    url: "url",
    description: "string",
  },
  projects: {
    name: "name",
    role: "nullable",
    startDate: "nullable",
    endDate: "nullable",
    url: "url",
    description: "string",
    highlights: "strings",
  },
  custom: { title: "nullable", body: "string" },
} as const;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, keys: string[]) {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function validUrl(value: unknown) {
  if (typeof value !== "string") return false;
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
function field(value: unknown, type: string): boolean {
  if (type === "nullable") return value === null || typeof value === "string";
  if (type === "url") return value === null || validUrl(value);
  if (type === "name")
    return typeof value === "string" && value.trim().length > 0;
  if (type === "strings")
    return (
      Array.isArray(value) && value.every((entry) => typeof entry === "string")
    );
  return typeof value === type;
}
export function isCvContentV1(value: unknown): value is CvContentV1 {
  if (
    !object(value) ||
    !exact(value, [
      "schemaVersion",
      "contact",
      "headline",
      "summary",
      "sections",
    ]) ||
    value.schemaVersion !== 1
  )
    return false;
  try {
    if (new TextEncoder().encode(JSON.stringify(value)).length > 1_048_576)
      return false;
  } catch {
    return false;
  }
  if (
    typeof value.headline !== "string" ||
    typeof value.summary !== "string" ||
    !Array.isArray(value.sections)
  )
    return false;
  const contact = value.contact;
  if (
    !object(contact) ||
    !exact(contact, ["fullName", "email", "phone", "location", "links"]) ||
    !Array.isArray(contact.links)
  )
    return false;
  if (
    !["fullName", "email", "phone", "location"].every((key) =>
      field(contact[key], "nullable"),
    )
  )
    return false;
  const ids = new Set<string>();
  const id = (candidate: unknown) => {
    if (
      typeof candidate !== "string" ||
      !UUID_PATTERN.test(candidate) ||
      ids.has(candidate.toLowerCase())
    )
      return false;
    ids.add(candidate.toLowerCase());
    return true;
  };
  if (
    !contact.links.every(
      (link: unknown) =>
        object(link) &&
        exact(link, ["id", "label", "url"]) &&
        id(link.id) &&
        typeof link.label === "string" &&
        validUrl(link.url),
    )
  )
    return false;
  return value.sections.every((section: unknown) => {
    if (
      !object(section) ||
      !exact(section, ["id", "kind", "title", "items"]) ||
      !id(section.id) ||
      typeof section.title !== "string" ||
      typeof section.kind !== "string" ||
      !Object.hasOwn(fields, section.kind) ||
      !Array.isArray(section.items)
    )
      return false;
    const shape = fields[section.kind as keyof Items];
    return section.items.every(
      (item: unknown) =>
        object(item) &&
        exact(item, ["id", ...Object.keys(shape)]) &&
        id(item.id) &&
        Object.entries(shape).every(([key, type]) => field(item[key], type)),
    );
  });
}
