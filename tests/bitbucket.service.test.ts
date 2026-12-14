import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosInstance } from 'axios';
import { BitbucketService } from '../src/services/bitbucket.service.js';

test('listPullRequestComments returns comment author and creation time', async () => {
  const getCalls: string[] = [];
  const client = {
    get: async (url: string) => {
      getCalls.push(url);
      return {
        data: {
          values: [
            {
              id: 101,
              content: { raw: 'Looks good.' },
              user: { display_name: 'Ada Lovelace' },
              created_on: '2026-05-12T10:05:00.000+00:00',
            },
            {
              id: 102,
              content: { raw: 'Please rename this variable.' },
              user: { display_name: 'Grace Hopper' },
              created_on: '2026-05-12T10:07:00.000+00:00',
              inline: { path: 'src/server.ts', from: 12, to: 14 },
            },
          ],
        },
      };
    },
  } as unknown as AxiosInstance;

  const service = new BitbucketService(client);

  const comments = await service.listPullRequestComments('acme', 'backend-api', 42);

  assert.deepEqual(comments, [
    {
      id: 101,
      content: 'Looks good.',
      author: 'Ada Lovelace',
      created_on: '2026-05-12T10:05:00.000+00:00',
    },
    {
      id: 102,
      content: 'Please rename this variable.',
      author: 'Grace Hopper',
      created_on: '2026-05-12T10:07:00.000+00:00',
      inline: { path: 'src/server.ts', from: 12, to: 14 },
    },
  ]);
  assert.deepEqual(getCalls, ['/repositories/acme/backend-api/pullrequests/42/comments']);
});

test('createPullRequestComment sends parent id when replying to a comment', async () => {
  let posted: { url: string; body: unknown } | undefined;
  const client = {
    post: async (url: string, body: unknown) => {
      posted = { url, body };
      return {
        data: {
          id: 201,
          content: { raw: 'Fixed.' },
          user: { display_name: 'Ada Lovelace' },
          created_on: '2026-05-12T11:00:00.000+00:00',
          inline: { path: 'src/server.ts', to: 14 },
          parent: { id: 102 },
        },
      };
    },
  } as unknown as AxiosInstance;

  const service = new BitbucketService(client);
  const comment = await service.createPullRequestComment(
    'acme', 'backend-api', 42, 'Fixed.', undefined, 102
  );

  assert.deepEqual(posted?.body, { content: { raw: 'Fixed.' }, pending: true, parent: { id: 102 } });
  assert.equal(comment.parent_id, 102);
});

test('updatePullRequest sends only provided fields and rejects empty updates', async () => {
  let put: { url: string; body: unknown } | undefined;
  const client = {
    put: async (url: string, body: unknown) => {
      put = { url, body };
      return { data: { id: 42, title: 'New', description: 'Desc', state: 'OPEN' } };
    },
  } as unknown as AxiosInstance;
  const service = new BitbucketService(client);

  const pr = await service.updatePullRequest('acme', 'backend-api', 42, { title: 'New' });
  assert.equal(put?.url, '/repositories/acme/backend-api/pullrequests/42');
  assert.deepEqual(put?.body, { title: 'New' });
  assert.equal(pr.description, 'Desc');

  await assert.rejects(() => service.updatePullRequest('acme', 'backend-api', 42, {}));
});
