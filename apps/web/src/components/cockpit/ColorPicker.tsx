import { DASHBOARD_COLORS, type DashboardColor } from '@hort/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PALETTE_BG } from '../../lib/palette.js';

interface ColorPickerProps {
  value: DashboardColor | null;
  onChange: (color: DashboardColor | null) => void;
}

/** Radio group of the cockpit palette; every option has a visible, translated name. */
export function ColorPicker({ value, onChange }: ColorPickerProps) {
  const { t } = useTranslation();
  const name = useId();
  const options: (DashboardColor | null)[] = [null, ...DASHBOARD_COLORS];
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('cockpit.color')}</legend>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {options.map((color) => (
          <label key={color ?? 'none'} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={name}
              checked={value === color}
              onChange={() => {
                onChange(color);
              }}
            />
            <span
              aria-hidden="true"
              className={`h-3 w-3 rounded-full border border-border ${color ? PALETTE_BG[color] : ''}`}
            />
            {color ? t(`cockpit.colors.${color}`) : t('cockpit.colorNone')}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
