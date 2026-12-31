import anthropic from '../assets/providers/anthropic.svg';
import googlegemini from '../assets/providers/googlegemini.svg';
import openai from '../assets/providers/openai.svg';

/** Small brand glyphs for the three wire formats, keyed by format name. */
const FORMAT_ICONS: Record<string, string> = {
  openai,
  anthropic,
  gemini: googlegemini,
};

export function FormatGlyph({ format, className = 'w-3.5 h-3.5' }: { format: string; className?: string }) {
  const icon = FORMAT_ICONS[format];
  if (!icon) return null;
  return (
    <img
      src={icon}
      alt={format}
      title={format}
      className={`${className} shrink-0 object-contain opacity-80`}
      draggable={false}
    />
  );
}
