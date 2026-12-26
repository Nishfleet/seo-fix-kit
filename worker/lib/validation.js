import { z } from "zod";
import { cleanBlock, cleanText } from "../../shared/text.js";
import { urlTooLongMessage } from "../../shared/public-check/url.js";

/** @param {number} maxLength
 * @returns {import("zod").ZodType<string>}
 */
const text = (maxLength) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => cleanText(value ?? "", maxLength));

const multilineText = (/** @type {number} */ maxLength) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => cleanBlock(value ?? "", maxLength));

const number = () =>
  z.preprocess((value) => (value === "" || value === null ? undefined : value), z.coerce.number().finite().optional());

const flag = () =>
  z.preprocess(
    (value) => (value === "true" ? true : value === "false" ? false : value),
    z.boolean().nullish().transform(Boolean)
  );

const record = () =>
  z
    .record(z.string(), z.unknown())
    .nullish()
    .transform((value) => value || {});

const EMAIL_MAX_LENGTH = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX_LENGTH)
  .pipe(z.email({ pattern: EMAIL_PATTERN }));

const email = (message = "Enter a valid email address.") =>
  z
    .string({ error: message })
    .trim()
    .toLowerCase()
    .max(EMAIL_MAX_LENGTH, { error: message })
    .pipe(z.email({ pattern: EMAIL_PATTERN, error: message }));

const optionalEmail = () =>
  z
    .unknown()
    .optional()
    .transform((value) => parsedOrEmpty(emailSchema, String(value || "")));

const inviteCodeSchema = z
  .string()
  .trim()
  .min(8)
  .max(120)
  .regex(/^[A-Za-z0-9_-]+$/);

const accessTokenSchema = z
  .string()
  .trim()
  .min(32)
  .max(160)
  .regex(/^[A-Za-z0-9_-]+$/);

const uuidSchema = z.string().regex(/^[a-f0-9-]{32,40}$/i);

const reportIdSchema = z.string().regex(/^[a-z0-9][a-z0-9.-]{12,120}$/i);

const httpUrlSchema = z.url({ protocol: /^https?$/ });

const isoDateSchema = z.coerce.date().transform((date) => date.toISOString());

/** @template T
 * @param {import("zod").ZodType<T>} schema
 * @param {unknown} value
 * @returns {T | ""}
 */
function parsedOrEmpty(schema, value) {
  const result = schema.safeParse(value);
  return result.success ? result.data : "";
}

/** @template {{ [key: string]: import("zod").ZodType }} T
 * @param {T} shape
 * @param {Record<string, keyof T>} [aliases]
 * @returns {import("zod").ZodType<import("zod").output<import("zod").ZodObject<T> > >}
 */
function body(shape, aliases = {}) {
  const schema = z.object(shape);
  if (!Object.keys(aliases).length) return schema;
  return z.preprocess((input) => {
    if (!input || typeof input !== "object") return input;
    const output = { ...input };
    for (const [alias, key] of Object.entries(aliases)) {
      if (output[key] === undefined && output[alias] !== undefined) output[key] = output[alias];
    }
    return output;
  }, schema);
}

/** @param {string | false | undefined} expected
 * @returns {string}
 */
function typeName(expected) {
  if (expected === "string") return "text";
  return `${/^[aeiou]/.test(String(expected)) ? "an" : "a"} ${expected}`;
}

/** @param {{ [key: string]: unknown, path?: PropertyKey[], code: string, message?: string, expected?: string, errors?: { code?: string, expected?: string }[][] }} issue
 * @returns {string} what is wrong, in words for a person. The field's own key never appears in it: parseJsonBody returns
 *   the key as `field`, so a form can show the message under that field.
 */
function describeIssue(issue) {
  const key = issue.path?.length ? issue.path.join(".") : "";
  const subject = key ? "This value" : "Request body";
  if (issue.code === "invalid_type") return `${subject} must be ${typeName(issue.expected)}.`;
  if (issue.code === "invalid_union" && issue.errors?.length) {
    const expected = issue.errors.map((branch) => branch[0]?.code === "invalid_type" && branch[0].expected);
    if (expected.every(Boolean)) return `${subject} must be ${expected.map(typeName).join(" or ")}.`;
  }
  if (issue.code === "too_big") {
    const max = Number(issue.maximum);
    if (!Number.isFinite(max)) return `${subject} is too long or too large.`;
    const limit = max.toLocaleString("en-US");
    if (issue.origin === "string" && /(^|[._])url$|Url$/.test(key)) return urlTooLongMessage(max);
    if (issue.origin === "string") return `That’s too long. Use ${limit} characters or fewer.`;
    if (issue.origin === "array" || issue.origin === "set") return `That’s too many. Use ${limit} or fewer.`;
    return `${subject} must be ${limit} or less.`;
  }
  if (issue.code === "too_small") {
    const min = Number(issue.minimum);
    if (!Number.isFinite(min)) return `${subject} is too short or too small.`;
    const limit = min.toLocaleString("en-US");
    if (issue.origin === "string")
      return min > 1 ? `That’s too short. Use at least ${limit} characters.` : "This can’t be empty.";
    if (issue.origin === "array" || issue.origin === "set") return `That’s too few. Use at least ${limit}.`;
    return `${subject} must be ${limit} or more.`;
  }
  return `${subject} is invalid.`;
}

/** @template T
 * @param {Request} request
 * @param {import("zod").ZodType<T>} schema
 * @returns {Promise<{ data: T, error?: undefined } | { error: { error: string, field?: string }, data?: undefined }>}
 */
async function parseJsonBody(request, schema) {
  const input = await request.json().catch(() => undefined);
  if (Array.isArray(input)) return { error: { error: "Request body must be a JSON object, not a list." } };
  const value = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const result = schema.safeParse(value, { error: describeIssue });
  if (result.success) return { data: result.data };
  const [issue] = result.error.issues;
  return { error: { error: issue.message, ...(issue.path?.length ? { field: issue.path.join(".") } : {}) } };
}

export {
  EMAIL_MAX_LENGTH,
  accessTokenSchema,
  body,
  cleanText,
  email,
  emailSchema,
  flag,
  httpUrlSchema,
  inviteCodeSchema,
  isoDateSchema,
  number,
  optionalEmail,
  parseJsonBody,
  parsedOrEmpty,
  record,
  reportIdSchema,
  multilineText,
  text,
  uuidSchema,
  z
};
