import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { TagInput } from './TagInput.js';

const TAGS = [
  { id: 't1', name: 'funk', count: 9 },
  { id: 't2', name: 'funkgeräte', count: 3 },
  { id: 't3', name: 'dev', count: 1 },
];

function Harness({ initial = [] }: { initial?: string[] }) {
  const [tags, setTags] = useState(initial);
  return (
    <>
      <TagInput value={tags} onChange={setTags} />
      <output data-testid="value">{tags.join('|')}</output>
    </>
  );
}

function setup(initial: string[] = []) {
  mockFetchRoutes({
    'GET /api/tags': (request) => {
      const q = new URL(request.url).searchParams.get('q') ?? '';
      return { status: 200, body: { items: TAGS.filter((tag) => tag.name.startsWith(q)) } };
    },
  });
  renderWithQuery(<Harness initial={initial} />);
  return {
    input: screen.getByRole('combobox', { name: 'Tags' }),
    value: () => screen.getByTestId('value').textContent,
  };
}

describe('TagInput', () => {
  it('adds typed tags with Enter and comma, without duplicates', async () => {
    const { input, value } = setup();
    await userEvent.type(input, 'Ham Radio{Enter}cw,ham radio,');
    expect(value()).toBe('Ham Radio|cw');
    expect(input).toHaveValue('');
  });

  it('pasting a comma-separated list adds every tag', async () => {
    const { input, value } = setup();
    await userEvent.click(input);
    await userEvent.paste('a, b , c');
    expect(value()).toBe('a|b');
    expect(input).toHaveValue('c');
  });

  it('suggests existing tags; arrow keys and Enter pick one', async () => {
    const { input, value } = setup(['funk']);
    await userEvent.type(input, 'fu');
    const listbox = await screen.findByRole('listbox', { name: 'Tag suggestions' });
    // Already selected tags are not suggested again.
    await waitFor(() => {
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['funkgeräte3']);
    });
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('funkgeräte');
    expect(input.getAttribute('aria-activedescendant')).toBe(
      screen.getByRole('option', { selected: true }).id,
    );
    await userEvent.keyboard('{Enter}');
    expect(value()).toBe('funk|funkgeräte');
    expect(listbox).not.toBeVisible();
  });

  it('Escape closes the suggestions, Backspace in the empty field removes the last tag', async () => {
    const { input, value } = setup(['a', 'b']);
    await userEvent.type(input, 'd');
    await screen.findByRole('option', { name: /dev/ });
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await userEvent.clear(input);
    await userEvent.keyboard('{Backspace}');
    expect(value()).toBe('a');
  });

  it('chips have a remove button that keeps focus in the field', async () => {
    const { input, value } = setup(['keep', 'drop']);
    await userEvent.click(screen.getByRole('button', { name: 'Remove tag drop' }));
    expect(value()).toBe('keep');
    expect(input).toHaveFocus();
  });

  it('shows twenty suggestions and says when more match', async () => {
    const many = Array.from({ length: 111 }, (_, i) => ({
      id: `m${String(i)}`,
      name: `tag-${String(i)}`,
      count: 1,
    }));
    mockFetchRoutes({
      'GET /api/tags': (request) => {
        const limit = Number(new URL(request.url).searchParams.get('limit'));
        return { status: 200, body: { items: many.slice(0, limit) } };
      },
    });
    renderWithQuery(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Tags' });
    await userEvent.type(input, 'tag-');
    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(20);
    });
    expect(input).toHaveAccessibleDescription(
      /More tags match than these 20: type more to narrow them down\./,
    );
  });
});
