import type {
  ApiToken,
  CreateApiTokenRequest,
  CreateApiTokenResponse,
  TokenScope,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const tokenKeys = { all: ['tokens'] as const };

export const tokensQuery = queryOptions({
  queryKey: tokenKeys.all,
  queryFn: async (): Promise<ApiToken[]> => (await unwrap(api.GET('/tokens'))).items,
});

export const tokenApi = {
  create: (body: CreateApiTokenRequest & { scope: TokenScope }): Promise<CreateApiTokenResponse> =>
    unwrap(
      api.POST('/tokens', { body: { ...omitUndefined(body), name: body.name, scope: body.scope } }),
    ),
  revoke: async (id: string): Promise<void> => {
    await unwrap(api.DELETE('/tokens/{id}', { params: { path: { id } } }));
  },
};
