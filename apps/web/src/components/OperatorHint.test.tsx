import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OperatorHint } from './OperatorHint.js';

describe('OperatorHint', () => {
  it('offers the command Hort understands', async () => {
    const onApply = vi.fn();
    render(<OperatorHint q='collection:"YouTube-Abos"' onApply={onApply} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'collection:"YouTube-Abos" is not a search command, so it was searched as text. Did you mean in:YouTube-Abos?',
    );
    await userEvent.click(screen.getByRole('button', { name: 'in:YouTube-Abos' }));
    expect(onApply).toHaveBeenCalledWith('in:YouTube-Abos');
  });

  it('stays quiet for queries Hort understands', () => {
    const { container } = render(<OperatorHint q="in:Work rust" onApply={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
