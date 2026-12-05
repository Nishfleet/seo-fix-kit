import { COMPARISONS } from "./acquisition-pages.js";
import { GLOSSARY } from "./glossary.js";
import { INTEGRATIONS } from "./integrations-catalog.js";
import { TEMPLATES } from "./templates.js";

export const GROWTH_PATHS = [
  "/integrations",
  ...INTEGRATIONS.map((item) => `/integrations/${item.slug}`),
  "/glossary",
  ...GLOSSARY.map((entry) => `/glossary/${entry.slug}`),
  "/templates",
  ...TEMPLATES.map((item) => `/templates/${item.slug}`),
  "/vs",
  ...COMPARISONS.map((item) => `/alternatives/${item.slug}`)
];
