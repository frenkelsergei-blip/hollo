import React from 'react';
import { HOLIDAY_GLYPHS } from './glyphs';

/**
 * A holiday's own icon: an original line glyph on a tile in the holiday's colour (Ember by day),
 * a lit lamp on the night page (Lantern). size: xs 18px · s 24px · m 40px · xl 88px.
 */
export const HolidayGlyph: React.FC<{ icon: string; className?: string }> = ({ icon, className }) => (
  <svg className={`hcal-glyph ${className || ''}`} viewBox="0 0 24 24" aria-hidden
    // Static markup from glyphs.ts (written for Hollo), never user text
    dangerouslySetInnerHTML={{ __html: HOLIDAY_GLYPHS[icon] || HOLIDAY_GLYPHS.burst }} />
);

export const HolidayIcon: React.FC<{ icon: string; hue: string; size?: 'xs' | 's' | 'm' | 'xl'; title?: string }> = ({ icon, hue, size = 's', title }) => (
  <span className="hcal-hi" data-size={size} style={{ ['--hue' as string]: hue }} title={title} role={title ? 'img' : undefined} aria-label={title}>
    <HolidayGlyph icon={icon} />
  </span>
);
