import type {
  CreateShareRequest,
  PublicShare,
  Share,
  ShareKind,
  UnlockShareResponse,
  UpdateShareRequest,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const shareKeys = {
  all: ['shares'] as const,
  forTarget: (kind: ShareKind, targetId: string) => ['shares', kind, targetId] as const,
  public: (token: string, access: string | null) => ['public-share', token, access] as const,
};

export const sharesQuery = queryOptions({
  queryKey: shareKeys.all,
  queryFn: async (): Promise<Share[]> => (await unwrap(api.GET('/shares'))).items,
});

export const targetSharesQuery = (kind: ShareKind, targetId: string) =>
  queryOptions({
    queryKey: shareKeys.forTarget(kind, targetId),
    queryFn: async (): Promise<Share[]> =>
      (await unwrap(api.GET('/shares', { params: { query: { kind, targetId } } }))).items,
  });

export const shareApi = {
  create: (
    body: CreateShareRequest & { includeSubcollections: boolean; includeNotesAndTags: boolean },
  ): Promise<Share> =>
    unwrap(api.POST('/shares', { body: { ...omitUndefined(body), ...pick(body) } })),
  update: (id: string, body: UpdateShareRequest): Promise<Share> =>
    unwrap(api.PATCH('/shares/{id}', { params: { path: { id } }, body: omitUndefined(body) })),
  revoke: async (id: string): Promise<void> => {
    await unwrap(api.DELETE('/shares/{id}', { params: { path: { id } } }));
  },
};

function pick(
  body: CreateShareRequest & { includeSubcollections: boolean; includeNotesAndTags: boolean },
) {
  return {
    kind: body.kind,
    targetId: body.targetId,
    includeSubcollections: body.includeSubcollections,
    includeNotesAndTags: body.includeNotesAndTags,
  };
}

/** The public link of a share on this instance. */
/** The public address of a share; `origin` from {@link serverOrigin} (not the app's own address). */
export const shareUrl = (origin: string, token: string) => `${origin}/s/${token}`;

export const publicShareQuery = (token: string, access: string | null) =>
  queryOptions({
    queryKey: shareKeys.public(token, access),
    queryFn: (): Promise<PublicShare> =>
      unwrap(
        api.GET('/public/shares/{token}', {
          params: { path: { token }, query: access ? { access } : {} },
        }),
      ),
    retry: false,
  });

export function unlockShare(token: string, password: string): Promise<UnlockShareResponse> {
  return unwrap(
    api.POST('/public/shares/{token}/unlock', { params: { path: { token } }, body: { password } }),
  );
}
