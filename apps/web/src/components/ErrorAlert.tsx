import {
  IMPORT_MAX_BYTES,
  isErrorReason,
  isImportFailureReason,
  type FieldIssue,
} from '@hort/shared';
import { useTranslation } from 'react-i18next';
import { ApiRequestError } from '../api/client.js';

type IssueKind = 'required' | 'notAbsolute' | 'tooLong' | 'tooShort' | 'invalid';

function issueKind(code: string): IssueKind {
  switch (code) {
    case 'required':
    case 'invalid_type':
      return 'required';
    case 'not_absolute':
      return 'notAbsolute';
    case 'too_big':
      return 'tooLong';
    case 'too_small':
      return 'tooShort';
    default:
      return 'invalid';
  }
}

/**
 * The fields an API validation error names, with the label the form shows for each. `fields`
 * maps a field's path (`webdav.url`) or its last part (`url`) to that label; issues of fields
 * the form does not know are left out.
 */
export function fieldProblems(
  issues: readonly FieldIssue[],
  fields: Readonly<Record<string, string>>,
): { label: string; kind: IssueKind }[] {
  const seen = new Set<string>();
  const problems: { label: string; kind: IssueKind }[] = [];
  for (const issue of issues) {
    const names = issue.path.filter((part): part is string => typeof part === 'string');
    const label = fields[names.join('.')] ?? fields[names.at(-1) ?? ''];
    if (label === undefined || seen.has(label)) continue;
    seen.add(label);
    problems.push({ label, kind: issueKind(issue.code) });
  }
  return problems;
}

/**
 * Shows a translated message for an API or network error. With `fields` (API field → label in
 * the form), a validation error also says which fields are wrong and why.
 */
export function ErrorAlert({
  error,
  fields,
}: {
  error: unknown;
  fields?: Readonly<Record<string, string>>;
}) {
  const { t } = useTranslation();
  if (!error) return null;
  const code = error instanceof ApiRequestError ? error.code : 'INTERNAL';
  // An import names its reason (ADR 0037): a damaged JSON file is not "no bookmarks export".
  const reason =
    error instanceof ApiRequestError && code === 'INVALID_IMPORT_FILE'
      ? error.issues.find((issue) => issue.path[0] === 'file')?.code
      : undefined;
  // Other errors may carry a more precise reason (ERROR_REASONS), e.g. "wrong password".
  const precise =
    error instanceof ApiRequestError
      ? error.issues.map((issue) => issue.code).find(isErrorReason)
      : undefined;
  const message =
    reason !== undefined && isImportFailureReason(reason)
      ? t(`importFailure.${reason}`)
      : precise
        ? t(`errorReason.${precise}`)
        : t(`errors.${code}`, { max: IMPORT_MAX_BYTES / 1024 / 1024 });
  const problems =
    fields && error instanceof ApiRequestError && code === 'VALIDATION_FAILED'
      ? fieldProblems(error.issues, fields)
      : [];
  return (
    <div
      role="alert"
      className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
    >
      {message}
      {problems.length > 0 ? (
        <ul className="mt-1 list-disc pl-5">
          {problems.map(({ label, kind }) => (
            <li key={label}>{t(`fieldIssue.${kind}`, { field: label })}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
