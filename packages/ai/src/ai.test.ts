import { describe, expect, it } from 'vitest';
import {
  AiProviderError,
  chat,
  embed,
  embeddingText,
  fromBlob,
  askPrompt,
  citedSources,
  cleanSummary,
  normalize,
  organizePrompt,
  parseOrganizeAnswer,
  parseTagAnswer,
  summaryPrompt,
  reciprocalRankFusion,
  tagPrompt,
  textHash,
  toBlob,
  VectorMatrix,
  type PostJson,
  type ProviderConfig,
} from './index.js';

const ollama: ProviderConfig = {
  provider: 'ollama',
  baseUrl: 'http://ollama:11434/',
  apiKey: '',
  embeddingModel: 'nomic-embed-text',
  chatModel: 'llama3.2',
};
const openai: ProviderConfig = {
  ...ollama,
  provider: 'openai',
  baseUrl: 'https://api.example/v1',
  apiKey: 'sk-test',
};

function fakePost(answer: (url: string, body: unknown) => { status: number; json: unknown }) {
  const calls: { url: string; body: unknown; headers: Record<string, string> }[] = [];
  const post: PostJson = (url, body, headers) => {
    calls.push({ url, body, headers });
    return Promise.resolve(answer(url, body));
  };
  return { post, calls };
}

describe('providers', () => {
  it('embeds with Ollama and OpenAI-compatible APIs', async () => {
    const o = fakePost(() => ({
      status: 200,
      json: {
        embeddings: [
          [1, 0],
          [0, 1],
        ],
      },
    }));
    expect(await embed(ollama, o.post, ['a', 'b'])).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(o.calls[0]).toMatchObject({
      url: 'http://ollama:11434/api/embed',
      body: { model: 'nomic-embed-text', input: ['a', 'b'], truncate: true },
    });
    expect(o.calls[0]?.headers.authorization).toBeUndefined();

    const a = fakePost(() => ({
      status: 200,
      json: {
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      },
    }));
    expect(await embed(openai, a.post, ['a', 'b'])).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(a.calls[0]?.url).toBe('https://api.example/v1/embeddings');
    expect(a.calls[0]?.headers.authorization).toBe('Bearer sk-test');
    expect(await embed(openai, a.post, [])).toEqual([]);
  });

  it('reports provider errors and malformed answers', async () => {
    const denied = fakePost(() => ({ status: 401, json: { error: { message: 'Bad key' } } }));
    await expect(embed(openai, denied.post, ['a'])).rejects.toEqual(
      new AiProviderError('Bad key', 401),
    );
    const missing = fakePost(() => ({ status: 404, json: { error: 'model "x" not found' } }));
    await expect(embed(ollama, missing.post, ['a'])).rejects.toThrow('model "x" not found');
    const odd = fakePost(() => ({ status: 200, json: { embeddings: [[1], [1, 2]] } }));
    await expect(embed(ollama, odd.post, ['a', 'b'])).rejects.toThrow('different sizes');
    const short = fakePost(() => ({ status: 200, json: { embeddings: [[1]] } }));
    await expect(embed(ollama, short.post, ['a', 'b'])).rejects.toThrow('no embedding');
  });

  it('chats with both providers', async () => {
    const o = fakePost(() => ({ status: 200, json: { message: { content: '{"tags":[]}' } } }));
    expect(await chat(ollama, o.post, [{ role: 'user', content: 'hi' }], { json: true })).toBe(
      '{"tags":[]}',
    );
    expect(o.calls[0]?.body).toMatchObject({ model: 'llama3.2', stream: false, format: 'json' });
    const a = fakePost(() => ({
      status: 200,
      json: { choices: [{ message: { content: 'Hello' } }] },
    }));
    expect(await chat(openai, a.post, [{ role: 'user', content: 'hi' }])).toBe('Hello');
    expect(a.calls[0]?.url).toBe('https://api.example/v1/chat/completions');
  });
});

describe('vectors', () => {
  it('normalizes and round-trips through blobs', () => {
    const v = normalize([3, 4]);
    expect([...v].map((x) => Math.round(x * 100) / 100)).toEqual([0.6, 0.8]);
    expect([...fromBlob(toBlob(v))]).toEqual([...v]);
    expect([...normalize([0, 0])]).toEqual([0, 0]);
  });

  it('finds the nearest rows, with filters, exclusions and a minimum score', () => {
    const matrix = new VectorMatrix(
      [
        { id: 'a', vector: normalize([1, 0]) },
        { id: 'b', vector: normalize([0.9, 0.1]) },
        { id: 'c', vector: normalize([0, 1]) },
        { id: 'd', vector: normalize([1, 1]) },
        { id: 'wrong-size', vector: normalize([1, 2, 3]) },
      ],
      2,
    );
    expect(matrix.size).toBe(4);
    const q = normalize([1, 0]);
    expect(matrix.nearest(q, 2).map((h) => h.id)).toEqual(['a', 'b']);
    expect(matrix.nearest(q, 10).map((h) => h.id)).toEqual(['a', 'b', 'd', 'c']);
    expect(matrix.nearest(q, 2, { exclude: 'a' }).map((h) => h.id)).toEqual(['b', 'd']);
    expect(matrix.nearest(q, 5, { allowed: new Set(['c', 'd']) }).map((h) => h.id)).toEqual([
      'd',
      'c',
    ]);
    expect(matrix.nearest(q, 5, { minScore: 0.5 }).map((h) => h.id)).toEqual(['a', 'b', 'd']);
    expect(matrix.vectorOf('c')).toEqual(normalize([0, 1]));
    expect(matrix.vectorOf('x')).toBeNull();
  });

  it('scans 10,000 vectors of 768 dimensions quickly', () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: String(i),
      vector: normalize(Array.from({ length: 768 }, (_, j) => Math.sin(i * 7 + j))),
    }));
    const matrix = new VectorMatrix(rows, 768);
    const query = normalize(Array.from({ length: 768 }, (_, j) => Math.cos(j)));
    matrix.nearest(query, 50); // warm up
    const started = performance.now();
    const hits = matrix.nearest(query, 50);
    expect(performance.now() - started).toBeLessThan(100);
    expect(hits).toHaveLength(50);
  });

  it('fuses rankings', () => {
    expect(
      reciprocalRankFusion([
        ['a', 'b', 'c'],
        ['c', 'a', 'd'],
      ]),
    ).toEqual(['a', 'c', 'b', 'd']);
  });
});

describe('embedding text', () => {
  it('puts the telling parts first and caps the length', () => {
    const text = embeddingText({
      title: ' Rust book ',
      description: 'Learn Rust',
      url: 'https://www.doc.rust-lang.org/book/',
      tags: ['rust', 'lang'],
      note: '',
      content: 'Chapter   one\n\nis here',
    });
    expect(text).toBe(
      'Rust book\nLearn Rust\nTags: rust, lang\nSite: doc.rust-lang.org\nChapter one is here',
    );
    expect(
      embeddingText({
        title: 'x',
        description: '',
        url: 'n',
        tags: [],
        note: '',
        content: 'y'.repeat(9000),
      }),
    ).toHaveLength(4000);
    expect(textHash('m', 'a')).not.toBe(textHash('m2', 'a'));
  });
});

describe('tag suggestions', () => {
  const opts = { vocabulary: ['Recipes', 'Rust', 'web dev'], exclude: ['rust'] };

  it('reads JSON objects, arrays, code fences and prose around them', () => {
    expect(parseTagAnswer('{"tags": ["recipes", "baking"]}', opts)).toEqual(['Recipes', 'baking']);
    expect(parseTagAnswer('Sure! ```json\n["#Web  Dev", "cooking."]\n```', opts)).toEqual([
      'web dev',
      'cooking',
    ]);
    expect(parseTagAnswer('Tags: {"tags":["a"]} hope this helps', opts)).toEqual(['a']);
  });

  it('drops tags the bookmark has, duplicates, non-strings, and caps the count', () => {
    expect(
      parseTagAnswer('{"tags": ["RUST", "x", "X", 3, null, "", "b", "c", "d", "e", "f"]}', opts),
    ).toEqual(['x', 'b', 'c', 'd', 'e']);
    expect(parseTagAnswer('{"tags": ["' + 'y'.repeat(150) + '"]}', opts)[0]).toHaveLength(100);
  });

  it('returns nothing for answers that are not JSON', () => {
    expect(parseTagAnswer('I cannot help with that.', opts)).toEqual([]);
    expect(parseTagAnswer('{"tags": "recipes"}', opts)).toEqual([]);
    expect(parseTagAnswer('{broken', opts)).toEqual([]);
  });

  it('shows the existing vocabulary and the page to the model', () => {
    const [system, user] = tagPrompt(
      {
        title: 'Pancakes',
        description: 'Fluffy',
        url: 'https://food.example/p',
        note: '',
        content: 'Mix   flour',
        tags: ['breakfast'],
      },
      ['Recipes', 'Rust'],
    );
    expect(system?.role).toBe('system');
    expect(system?.content).toContain('JSON');
    expect(user?.content).toContain('Existing tags: Recipes, Rust');
    expect(user?.content).toContain('Already tagged: breakfast');
    expect(user?.content).toContain('Page text: Mix flour');
    expect(user?.content).not.toContain('Note:');
  });
});

describe('summaries and answers', () => {
  it('asks for a summary in the account language and cleans the answer', () => {
    const [system, user] = summaryPrompt(
      { title: 'T', url: 'https://t.example/', text: 'a  b' },
      'de',
    );
    expect(system?.content).toContain('in German');
    expect(user?.content).toContain('a b');
    expect(cleanSummary('Summary: "It explains X."')).toBe('It explains X.');
    expect(cleanSummary('Zusammenfassung: Text\n\n\n\nmehr')).toBe('Text\n\nmehr');
  });

  it('numbers the sources, keeps the history and finds the citations', () => {
    const messages = askPrompt(
      'What about rust?',
      [
        { title: 'Rust book', url: 'https://r.example/', text: 'Ownership' },
        { title: 'Go', url: 'https://g.example/', text: 'Goroutines' },
      ],
      [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      'en',
    );
    expect(messages[0]?.content).toContain('[1] Rust book\nhttps://r.example/\nOwnership');
    expect(messages[0]?.content).toContain('[2] Go');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(citedSources('Rust uses ownership [1][1], unlike Go [2] and [7].', 2)).toEqual([1, 2]);
    expect(askPrompt('x', [], [], 'en')[0]?.content).toContain('no matching sources');
  });
});

describe('organizing', () => {
  it('lists collections and numbered bookmarks for the model', () => {
    const [, user] = organizePrompt(
      [{ title: 'Pasta', site: 'food.example', tags: ['italian'] }],
      ['Cooking', 'Work / Tools'],
      'de',
    );
    expect(user?.content).toContain('- Work / Tools');
    expect(user?.content).toContain('1. Pasta (food.example) #italian');
  });

  it('keeps only valid assignments to existing or new collections', () => {
    const answer = `Here: {"assign": [
      {"b": 1, "c": "cooking"}, {"b": 2, "c": "NEW: Travel / Asia"}, {"b": 2, "c": "Cooking"},
      {"b": 3, "c": "Unknown"}, {"b": 9, "c": "Cooking"}, {"b": "4", "c": "Cooking"},
      {"b": 5, "c": "new:  "}]}`;
    expect(parseOrganizeAnswer(answer, 5, ['Cooking', 'Work / Tools'])).toEqual([
      { index: 0, target: { kind: 'existing', path: 'Cooking' } },
      { index: 1, target: { kind: 'new', name: 'Travel Asia' } },
    ]);
    expect(parseOrganizeAnswer('no json', 3, [])).toEqual([]);
  });
});
