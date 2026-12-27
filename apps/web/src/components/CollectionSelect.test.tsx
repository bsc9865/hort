import type { CollectionSummary } from '@hort/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { CollectionSelect } from './CollectionSelect.js';

const collection = (id: string, path: string, parentId: string | null, bookmarkCount: number) =>
  ({ id, name: path, path, parentId, bookmarkCount, smartQuery: null }) as CollectionSummary;

const COLLECTIONS = [
  collection('yt', 'YouTube-Abos', null, 0),
  collection('music', 'YouTube-Abos / Musik', 'yt', 12),
  collection('work', 'Work / Tools', null, 3),
];

function Harness() {
  const [value, setValue] = useState<string | null>(null);
  return (
    <>
      <CollectionSelect
        label="Inside"
        value={value}
        onChange={setValue}
        collections={COLLECTIONS}
        noneLabel="(top level)"
      />
      <output data-testid="value">{value ?? 'none'}</output>
    </>
  );
}

describe('CollectionSelect', () => {
  it('finds a collection by part of its path and picks it with Enter', async () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Inside' });
    expect(input).toHaveValue('(top level)');
    await userEvent.click(input);
    // Everything at first, counted with sub-collections.
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.getByRole('option', { name: 'YouTube-Abos' })).toHaveTextContent('12');
    await userEvent.type(input, 'tools');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Work / Tools3',
    ]);
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('value')).toHaveTextContent('work');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    // While focused the choice is the placeholder; after leaving, the value.
    expect(input).toHaveAttribute('placeholder', 'Work / Tools');
    await userEvent.tab();
    expect(input).toHaveValue('Work / Tools');
  });

  it('chooses with the arrow keys, back to none, and Escape keeps the choice', async () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Inside' });
    await userEvent.click(input);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(screen.getByTestId('value')).toHaveTextContent('yt');
    await userEvent.click(input);
    await userEvent.type(input, 'xyz');
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(screen.getByTestId('value')).toHaveTextContent('yt');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByTestId('value')).toHaveTextContent('none');
  });
});
